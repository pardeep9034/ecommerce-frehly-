import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import ProductApi from "@/apis/productApi";
import { invalidateProductLists } from "@/hooks/use-product";
import { parseCsvRecords } from "@/lib/csv";

// Header + one example row. The server refuses any other column, and names (category, brand, product type, unit
// name or code) must already exist. Columns: product-service productImport.service.js.
const TEMPLATE = [
  "slug,name,short_description,description,category,brand,product_type,is_organic,is_featured,sort_order,sku,barcode,quantity,unit,price,mrp,variant_status,variant_sort_order",
  'fresh-tomato,Fresh Tomato,"Farm fresh, red tomatoes",Picked every morning,Vegetables,Freshly,Fresh,false,false,0,TOM-500G,,500,g,40,45,ACTIVE,0',
  "",
].join("\r\n");
const TEMPLATE_HREF = `data:text/csv;charset=utf-8,${encodeURIComponent(TEMPLATE)}`;

const SUMMARY = [
  ["productsCreated", "Products created"],
  ["productsUpdated", "Products updated"],
  ["variantsCreated", "Variants created"],
  ["variantsUpdated", "Variants updated"],
  ["failedRows", "Failed rows"],
];

// Products Import CSV (super admin): pick a file, it is parsed here and sent as JSON rows; shows the counts and the
// rows that failed. Mounted only while open, so closing it clears the last result.
const ProductImportDialog = ({ onClose }) => {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);

  const importFile = async (file) => {
    setBusy(true);
    setError("");
    setResult(null);
    try {
      const rows = parseCsvRecords(await file.text());
      if (rows.length === 0) throw new Error("The file has no rows under the header");
      const { data } = await ProductApi.importProducts(rows);
      setResult(data);
      invalidateProductLists(queryClient);
    } catch (err) {
      setError(err.response?.data?.message || err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Import products</DialogTitle>
          <DialogDescription>
            One row per variant; rows with the same slug are one product. A new slug adds a product, a known one updates it;
            a new sku adds a variant, a known one updates it. Blank cells leave a value as it is. New products come in
            inactive. Category, brand, product type and unit must already exist. Up to 2000 rows.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-center gap-3">
          <input
            type="file"
            accept=".csv,text/csv"
            disabled={busy}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) importFile(file);
            }}
            className="text-sm file:mr-3 file:rounded-lg file:border file:border-border file:bg-white file:px-3 file:py-1.5 file:text-sm file:font-medium hover:file:bg-muted"
          />
          <a
            href={TEMPLATE_HREF}
            download="products-import-template.csv"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
          >
            <Download className="h-4 w-4" />
            Download template
          </a>
        </div>

        {busy && <p className="text-sm text-muted-foreground">Importing…</p>}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}

        {result && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              {SUMMARY.map(([key, label]) => (
                <div key={key} className="rounded-lg border border-border p-2.5">
                  <p className="text-[11px] text-muted-foreground">{label}</p>
                  <p className={`font-display text-lg font-bold ${key === "failedRows" && result[key] ? "text-destructive" : "text-foreground"}`}>
                    {result[key]}
                  </p>
                </div>
              ))}
            </div>
            {result.errors.length > 0 && (
              <div className="max-h-64 overflow-auto rounded-lg border border-border">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 bg-muted text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 font-medium">Row</th>
                      <th className="px-3 py-2 font-medium">Slug</th>
                      <th className="px-3 py-2 font-medium">SKU</th>
                      <th className="px-3 py-2 font-medium">Problem</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.errors.map((row) => (
                      <tr key={row.row} className="border-t border-border align-top">
                        <td className="px-3 py-2">{row.row}</td>
                        <td className="px-3 py-2 break-all">{row.slug}</td>
                        <td className="px-3 py-2 break-all">{row.sku}</td>
                        <td className="px-3 py-2">{row.message}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};

export default ProductImportDialog;
