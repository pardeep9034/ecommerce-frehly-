import CartRepository from "../repository/cart.repository.js";
import CartItemRepository from "../repository/cartItem.repository.js";
import initializeModels from "../../models/index.js";
import axios from "axios";
import { env } from "../../config/env.js";
import AppError from "../../utils/AppError.js";
import cartRepository from "../repository/cart.repository.js";
import cartItemRepository from "../repository/cartItem.repository.js";
import logger from "../../utils/Logger.js";
import { assertOnSale, availableStock, MAX_QUANTITY } from "./cartRules.js";
// import inventoryController from "../../../../inventory-service/src/modules/nventory/inventory.controller.js";

class addToCartService {
  async add(user, data, warehouse_id) {
    // product + inventory validation
    logger.debug("add() called", { data });
    const serviceValidation = await this.validateProductAndInventory(
      data,
      warehouse_id,
    );
    logger.debug("service validation", { serviceValidation });

    if (!serviceValidation.success) {
      throw new AppError(serviceValidation.message, 400);
    }

    const cart = await this.getOrCreateCart(user);
    logger.debug("user cart", { cart });

    if (!cart) {
      throw new AppError("cart not created", 400);
    }

    // check existing cart item
    const existingCartItem = await CartItemRepository.checkCartItem({
      cart_id: cart.id,
      variant_id: data.variant_id,
    });

    // existing cart item
    if (existingCartItem) {
      return await this.handleExistingCartItem(
        existingCartItem,
        serviceValidation.data.inventory,
        data,
      );
    }
    // const variantResponse=await fetch(`${env.API_GATEWAY_URL}/product-variant/variants/${data.variant_id}`)
    // const variant =await variantResponse.json()
    // if(!variant.success){
    //     throw new AppError("variant not found");
    // }
    // const inventoryresponse=await fetch(`${env.API_GATEWAY_URL}/inventory/variant/${data.variant_id}`,{
    //     headers:{
    //          "Content-Type": "application/json",
    //         "x-warehouse-id":warehouse_id
    //     }
    // })
    // const inventory=await variantResponse.json();

    // create new cart item (createCartItem checks quantity against available stock)
    return await this.createCartItem(
      cart,
      serviceValidation.data.inventory,
      data,
    );
  }

  //create cart
  async createCart(data, user_id) {
    try {
      const cart = await CartRepository.createCart(data);
      return {
        success: true,
        data: cart,
      };
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError(error.message, 500);
    }
  }

  // validate product + inventory
  async validateProductAndInventory(data, warehouseId) {
    // a 404 (unknown variant / store doesn't carry it) becomes a readable failure, not a raw axios error
    const notFound = (message) => (error) => {
      if (error.response?.status === 404) return { data: { success: false, message } };
      throw error;
    };
    const [productResponse, inventoryResponse] = await Promise.all([
      axios.get(
        `${env.API_GATEWAY_URL}/product-variant/variants/${data.variant_id}`,
      ).catch(notFound("Item not found")),

      axios.get(`${env.API_GATEWAY_URL}/inventory/variant/${data.variant_id}`, {
        headers: {
          "x-warehouse-id": warehouseId,
        },
      }).catch(notFound("Not available at your store")),
    ]);
    logger.debug("productResponse", { data: productResponse.data.data });
    logger.debug("inventoryResponse", { data: inventoryResponse.data.data });
    // product validation
    if (!productResponse.data.data || !productResponse.data.success) {
      return {
        success: false,
        message:
          productResponse?.data?.message || "product service unavailable",
      };
    }

    // only an ACTIVE variant of an ACTIVE product can be bought (409)
    assertOnSale(productResponse.data.data);

    // inventory validation
    if (!inventoryResponse.data.data || !inventoryResponse.data.success) {
      return {
        success: false,
        message:
          inventoryResponse?.data?.message || "inventory service unavailable",
      };
    }

    return {
      success: true,

      data: {
        variant: productResponse.data.data,
        inventory: inventoryResponse.data.data,
      },
    };
  }

  // get or create cart
  async getOrCreateCart(userId) {
    let cart = await CartRepository.getCartByUserId(userId);
    logger.debug("old cart", { cart });

    if (!cart) {
      cart = await CartRepository.createCart({ user_id: userId });
    }

    return cart.toJSON();
  }

  // existing cart item handling
  async handleExistingCartItem(existingCartItem, inventory, data) {
    const finalQuantity = existingCartItem.quantity + data.quantity;

    // remove cart item
    if (finalQuantity <= 0) {
      const deleteItem = await CartItemRepository.delete(existingCartItem.id);

      if (!deleteItem) {
        throw new AppError("cart item not removed", 400);
      }

      return {
        success: true,
        statusCode: 200,
        message: "cart item removed",
      };
    }

    // inventory validation (current_stock - reserved_stock)
    if (finalQuantity > availableStock(inventory)) {
      throw new AppError("inventory not available", 400);
    }

    // max quantity validation
    if (finalQuantity > MAX_QUANTITY) {
      throw new AppError("max quantity limit exceeded", 400);
    }

    // update quantity
    const updateQuantity = await CartItemRepository.updateQuantity(
      existingCartItem.id,
      finalQuantity,
    );

    if (!updateQuantity) {
      throw new AppError("cart item not updated", 400);
    }

    return {
      success: true,
      statusCode: 200,
      message: "cart item updated successfully",
      data: {
        id: existingCartItem.id,
        cart_id: existingCartItem.cart_id,
        variant_id: existingCartItem.variant_id,
        quantity: finalQuantity,
      },
    };
  }

  // create cart item
  async createCartItem(cart, inventory, data) {
    logger.debug("createCartItem", { inventory, data, cart });
    // inventory validation (current_stock - reserved_stock)
    if (data.quantity > availableStock(inventory)) {
      throw new AppError("inventory not available", 400);
    }

    // max quantity validation
    if (data.quantity > MAX_QUANTITY) {
      throw new AppError("max quantity limit exceeded", 400);
    }

    data.cart_id = cart.id;

    const cartItem = await CartItemRepository.add(data);

    if (!cartItem) {
      throw new AppError("cart item not added", 400);
    }

    return {
      success: true,
      statusCode: 201,
      message: "cart item added successfully",
      data: {
        id: cartItem.id,
        cart_id: cartItem.cart_id,
        variant_id: cartItem.variant_id,
        quantity: cartItem.quantity,
      },
    };
  }

  // someone else's cart id answers 404, same as a missing one
  async getCart(cartId, userId) {
    const cart = await CartRepository.findOne({
      where: { id: cartId, user_id: userId },
      include: [{ association: "items" }],
    });
    if (!cart) {
      throw new AppError("Cart not found", 404);
    }
    return cart;
  }

  async removeCartItem(userId, cartItemId) {
    const cart = await cartRepository.getCartByUserId(userId);
    const cartItem = cart && await CartItemRepository.findOne({ where: { id: cartItemId, cart_id: cart.id } });
    if (!cartItem) {
      throw new AppError("Cart item not found", 404);
    }
    await CartItemRepository.delete(cartItemId);
    return {
      success: true,
      message: "Cart item removed successfully",
    };
  }
 async cartByUserId(userId, warehouseId) {
  if (!userId) {
    throw new AppError("user id not found", 400);
  }

  const cart = await cartRepository.getCartByUserId(userId);

  // no cart yet is an empty cart; the row is made on the first add
  if (!cart) {
    return { id: null, user_id: userId, items: [] };
  }

  // Convert Sequelize instance → plain JS object
  const cartData = cart.toJSON();

  const cartItems = cartData.items || [];

  if (cartItems.length === 0) {
    return {
      ...cartData,
      items: [],
    };
  }

  const variantIds = cartItems.map(
    (item) => item.variant_id
  );

  const itemInfoResponse = await fetch(
    `${env.API_GATEWAY_URL}/product-variant/variants/by-ids`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        variantIds,
      }),
    }
  );

  if (!itemInfoResponse.ok) {
    throw new AppError(
      "Error occurred during fetching item info",
      502
    );
  }

  const itemInfo = await itemInfoResponse.json();

  // The order goes to this store, and picking another address at checkout can switch it, so a line the store
  // can't fill is unavailable here rather than a 404 at checkout. No store yet: nothing to check against.
  let stock = null;
  if (warehouseId) {
    const inventoryResponse = await axios.post(`${env.API_GATEWAY_URL}/inventory/validate`, { variantIds }, {
      headers: { "x-warehouse-id": warehouseId },
    }).catch(() => {
      throw new AppError("Couldn't check the items in your bag", 502);
    });
    stock = new Map(inventoryResponse.data.data.map((row) => [Number(row.variant_id), availableStock(row)]));
  }

  const variantMap = new Map(
    itemInfo.data.map((variant) => [
      Number(variant.id),
      variant,
    ])
  );

  const items = cartItems.map((item) => {
    const variant = variantMap.get(
      Number(item.variant_id)
    );

    if (!variant) {
      return {
        id: item.id,
        cart_id: item.cart_id,
        variant_id: item.variant_id,
        quantity: item.quantity,
        available: false,
      };
    }

    return {
      id: item.id,
      cart_id: item.cart_id,
      variant_id: item.variant_id,
      quantity: item.quantity,

      product_id: variant.product_id,
      product_name: variant.product_name,
      variant_name: variant.variant_name,

      price: variant.price,
      mrp: variant.mrp,
      image: variant.image,

      subtotal:
        Number(variant.price) *
        Number(item.quantity),

      // switched off in the catalog since it was added (checkout refuses it, 409), or this store can't fill it
      available: variant.on_sale === true
        && (!stock || Number(item.quantity) <= (stock.get(Number(item.variant_id)) ?? 0)),
    };
  });

  return {
    ...cartData,
    items,
  };
}
  async increaseQuantity(userId, cartItemId,warehouseId) {
    const cart = await cartRepository.getCartByUserId(userId);

    if (!cart) {
      throw new AppError("Cart not found", 404);
    }

    const cartItem = await cartItemRepository.findOne({
      where: { id: cartItemId, cart_id: cart.id },
    });

    if (!cartItem) {
      throw new AppError("Cart item not found", 404);
    }
    const variantInventoryResponse = await fetch(
      `${env.API_GATEWAY_URL}/inventory/variant/${cartItem.variant_id}`,{
         method:"GET",
        headers:{
            "x-warehouse-id":warehouseId
        }
      }
    );
    const vaiantInventory = await variantInventoryResponse.json();
    if (!variantInventoryResponse.ok) {
      if (variantInventoryResponse.status === 404) {
        throw new AppError("Not available at your store", 404);
      }
      throw new AppError("item not in inventory");
    }
    if (!vaiantInventory.success) {
      throw new AppError("item not in inventory");
    }
    // the inventory row is in .data; available = current_stock - reserved_stock
    if (cartItem.quantity + 1 > availableStock(vaiantInventory.data)) {
      throw new AppError("inventory not available", 400);
    }
    if (cartItem.quantity + 1 > MAX_QUANTITY) {
      throw new AppError("max quantity limit exceeded", 400);
    }
    cartItem.quantity += 1;
    await cartItem.save();

    return cartItem;
  }
  async decreaseQuantity(userId, cartItemId) {
    const cart = await cartRepository.getCartByUserId(userId);

    if (!cart) {
      throw new AppError("Cart not found", 404);
    }

    // only this user's cart; taking one off needs no stock check, so it works even when the item is out of stock
    const cartItem = await cartItemRepository.findOne({
      where: { id: cartItemId, cart_id: cart.id },
    });

    if (!cartItem) {
      throw new AppError("Cart item not found", 404);
    }

    cartItem.quantity -= 1;
    if (cartItem.quantity == 0) {
      await cartItem.destroy();
    } else {
      await cartItem.save();
    }
    return cartItem;
  }

  // Adds the bag a customer filled while signed out to their cart. Each line ends at most MAX_QUANTITY and at most
  // what the store can sell, and never below what the cart already held. A pack that isn't on sale, or that this
  // store doesn't have, is skipped. Returns the merged cart plus the skipped variant ids.
  async mergeCarts(userId, guestItems, warehouseId) {
    if (!guestItems?.length) {
      return { ...(await this.cartByUserId(userId, warehouseId)), skipped: [] };
    }

    const wanted = new Map();
    for (const { variant_id, quantity } of guestItems) {
      const variantId = Number(variant_id);
      wanted.set(variantId, (wanted.get(variantId) || 0) + Number(quantity));
    }
    const variantIds = [...wanted.keys()];

    // validate answers only the sellable variants; inventory/validate only the ones this store carries
    const [sellableResponse, inventoryResponse] = await Promise.all([
      axios.post(`${env.API_GATEWAY_URL}/product-variant/variants/validate`, { variantIds }),
      axios.post(`${env.API_GATEWAY_URL}/inventory/validate`, { variantIds }, {
        headers: { "x-warehouse-id": warehouseId },
      }),
    ]).catch(() => {
      throw new AppError("Couldn't check the items in your bag", 502);
    });
    const onSale = new Set(sellableResponse.data.data.map((variant) => Number(variant.id)));
    const stock = new Map(inventoryResponse.data.data.map((row) => [Number(row.variant_id), availableStock(row)]));

    const cart = await this.getOrCreateCart(userId);
    const lines = new Map((cart.items || []).map((item) => [Number(item.variant_id), item]));
    const skipped = [];

    // ponytail: two merges at the same moment can both insert a line for one variant; a unique
    // (cart_id, variant_id) index on cart_items would stop that (add() has the same gap)
    const { sequelize } = await initializeModels();
    await sequelize.transaction(async (transaction) => {
      for (const [variantId, quantity] of wanted) {
        const available = stock.get(variantId) ?? 0;
        if (!onSale.has(variantId) || available <= 0) {
          skipped.push(variantId);
          continue;
        }
        const line = lines.get(variantId);
        const have = line?.quantity || 0;
        const next = Math.max(have, Math.min(have + quantity, MAX_QUANTITY, available));
        if (!line) {
          await CartItemRepository.add({ cart_id: cart.id, variant_id: variantId, quantity: next }, { transaction });
        } else if (next !== have) {
          await CartItemRepository.updateQuantity(line.id, next, { transaction });
        }
      }
    });

    return { ...(await this.cartByUserId(userId, warehouseId)), skipped };
  }

  // after an order (order.created) and from Clear Bag
  async clearCart(userId) {
    const cart = await cartRepository.getCartByUserId(userId);
    if (cart) {
      await CartItemRepository.destroy({
        where: {
          cart_id: cart.id,
        },
      });
    }
  }
}
export default new addToCartService();
