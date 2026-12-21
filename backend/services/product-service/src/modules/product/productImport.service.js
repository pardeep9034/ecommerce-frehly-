import initializeModels from "../../models/index.js";
import { schema } from "../../middleware/validate.js";
import slugMaker from "../../utils/slugMaker.js";
import ProductRepository from "../repository/product.repository.js";

// Products Import CSV (super admin). One row = one variant; rows with the same slug are one product, applied in one
// transaction: the whole product goes in, or none of it does, and the other products still apply.
// Unknown slug -> new product, always INACTIVE (the super admin switches selling on later); known slug -> update.
// Unknown sku -> new variant; known sku -> update. The product's columns are read from its first row.
// A blank cell means "not given": required on create (the create schemas decide), left as is on update.
// Products keep their status: the import never switches selling on or off.

const blankless = (object) => Object.fromEntries(Object.entries(object).filter(([, value]) => value !== undefined && value !== ""));

// lower-cased name (or code) -> id. A key two records share maps to null, so it can't silently pick one of them.
const lookup = (records, keys) => {
  const map = new Map();
  for (const record of records) {
    for (const key of keys) {
      const k = String(record[key] ?? "").trim().toLowerCase();
      if (k) map.set(k, map.has(k) && map.get(k) !== record.id ? null : record.id);
    }
  }
  return map;
};

// Referenced records must already exist; the import never creates a category, brand, type or unit.
const resolve = (map, value, label) => {
  if (!value) return undefined;
  const id = map.get(value.trim().toLowerCase());
  if (id === undefined) throw new Error(`Unknown ${label} "${value}"`);
  if (id === null) throw new Error(`More than one ${label} is called "${value}"`);
  return id;
};

// The same Joi schemas the product and variant forms go through.
const check = (schemaName, data) => {
  const { error, value } = schema[schemaName].validate(data);
  if (error) throw new Error(error.details[0].message);
  return value;
};

const applyProduct = async (db, refs, slug, group, transaction) => {
  const counts = { productsCreated: 0, productsUpdated: 0, variantsCreated: 0, variantsUpdated: 0 };
  const first = group[0].cells;
  const fields = blankless({
    name: first.name,
    short_description: first.short_description,
    description: first.description,
    category_id: resolve(refs.category, first.category, "category"),
    brand_id: resolve(refs.brand, first.brand, "brand"),
    product_type_id: resolve(refs.productType, first.product_type, "product type"),
    is_organic: first.is_organic,
    is_featured: first.is_featured,
    sort_order: first.sort_order,
  });

  let product = await db.Product.findOne({ where: { slug }, transaction });
  if (product) {
    const value = check("updateProductSchema", { id: product.id, ...fields });
    delete value.id;
    if (value.name && (await ProductRepository.findExisting(value.name, slug, product.id))) {
      throw new Error(`Another product is already called "${value.name}"`);
    }
    await product.update(value, { transaction });
    counts.productsUpdated = 1;
  } else {
    const value = check("createProductSchema", fields);
    if (await ProductRepository.findExisting(value.name, slug)) throw new Error(`A product called "${value.name}" already exists`);
    product = await db.Product.create({ ...value, slug, status: "INACTIVE" }, { transaction });
    counts.productsCreated = 1;
  }

  const skus = new Set();
  for (const { row, cells } of group) {
    try {
      if (!cells.sku) throw new Error("sku is required");
      if (skus.has(cells.sku)) throw new Error(`sku ${cells.sku} is on more than one row`);
      skus.add(cells.sku);
      const variantFields = blankless({
        sku: cells.sku,
        barcode: cells.barcode,
        quantity: cells.quantity,
        measurement_unit_id: resolve(refs.unit, cells.unit, "unit"),
        price: cells.price,
        mrp: cells.mrp,
        status: cells.variant_status,
        sort_order: cells.variant_sort_order,
      });
      const variant = await db.ProductVariant.findOne({ where: { sku: cells.sku }, transaction });
      if (variant && variant.product_id !== product.id) throw new Error(`sku ${cells.sku} belongs to another product`);
      const value = variant
        ? check("updateVariantSchema", variantFields)
        : check("createVariantSchema", { ...variantFields, product_id: product.id });
      // Same rule as VariantServices.createVariant, checked against the stored values on an update.
      const { price, mrp } = { ...variant?.get(), ...value };
      if (price > mrp) throw new Error("Price should be less than or equal to MRP");
      if (variant) {
        await variant.update(value, { transaction });
        counts.variantsUpdated += 1;
      } else {
        await db.ProductVariant.create(value, { transaction });
        counts.variantsCreated += 1;
      }
    } catch (error) {
      error.row ??= row;
      throw error;
    }
  }
  return counts;
};

const reason = (error) =>
  error.name === "SequelizeUniqueConstraintError"
    ? `${Object.keys(error.fields ?? {}).join(", ") || "A value"} is already used`
    : error.message;

// rows: [{ slug, name, ..., sku, ... }] in file order; row numbers count the header as row 1.
export const importProducts = async (rows) => {
  const db = await initializeModels();
  const [categories, brands, productTypes, units] = await Promise.all([
    db.Category.findAll({ attributes: ["id", "name"] }),
    db.Brand.findAll({ attributes: ["id", "name"] }),
    db.ProductType.findAll({ attributes: ["id", "name", "code"] }),
    db.MeasurementUnit.findAll({ attributes: ["id", "name", "code"] }),
  ]);
  const refs = {
    category: lookup(categories, ["name"]),
    brand: lookup(brands, ["name"]),
    productType: lookup(productTypes, ["name", "code"]),
    unit: lookup(units, ["name", "code"]),
  };

  const summary = { productsCreated: 0, productsUpdated: 0, variantsCreated: 0, variantsUpdated: 0 };
  const errors = [];
  const groups = new Map();
  for (const [index, cells] of rows.entries()) {
    const row = index + 2;
    const slug = await slugMaker(cells.slug);
    if (!slug) {
      errors.push({ row, slug: "", sku: cells.sku ?? "", message: "slug is required" });
      continue;
    }
    if (!groups.has(slug)) groups.set(slug, []);
    groups.get(slug).push({ row, cells });
  }

  for (const [slug, group] of groups) {
    try {
      const counts = await db.sequelize.transaction((transaction) => applyProduct(db, refs, slug, group, transaction));
      for (const key of Object.keys(counts)) summary[key] += counts[key];
    } catch (error) {
      const failedRow = error.row ?? group[0].row;
      for (const { row, cells } of group) {
        const message = row === failedRow ? reason(error) : `Not applied: row ${failedRow} of this product failed`;
        errors.push({ row, slug, sku: cells.sku ?? "", message });
      }
    }
  }

  errors.sort((a, b) => a.row - b.row);
  return { ...summary, failedRows: errors.length, errors };
};
