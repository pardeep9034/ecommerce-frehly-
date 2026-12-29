import responseUtil from "../../utils/response.js";
import addToCartService from "./addToCart.service.js";
class addToCartController{
    async addToCart(req,res,next){
        try {
            const warehouseId = req.headers["x-warehouse-id"];
            const result=await addToCartService.add(req.user.user_id,req.body,warehouseId);

        return responseUtil.success(res, result, "Added to cart", 200);

        } catch (error) {
             next(error);
        }
    }

    // order-service reads the cart with the customer's own token, so only the owner's cart is found
    async getCart(req, res, next) {
        try {
            const cartId = parseInt(req.params.cartId);
            if (isNaN(cartId) || cartId <= 0) {
                return responseUtil.error(res, "Invalid cart ID", 400);
            }
            const result = await addToCartService.getCart(cartId, req.user.user_id);
            return responseUtil.success(res, result, "Cart retrieved successfully", 200);
        } catch (error) {
            next(error);
        }
    }

    async removeCartItem(req, res, next) {
        try {
            const cartItemId = parseInt(req.params.cartItemId);
            if (isNaN(cartItemId) || cartItemId <= 0) {
                return responseUtil.error(res, "Invalid cart item ID", 400);
            }
            const result = await addToCartService.removeCartItem(req.user.user_id, cartItemId);
            return responseUtil.success(res, result, "Cart item removed successfully", 200);
        } catch (error) {
            next(error);
        }
    }
    async cartByUserId(req,res,next){
        try{
            const result=await addToCartService.cartByUserId(req.user.user_id, req.headers["x-warehouse-id"]);

          return  responseUtil.success(res,result,"user cart fetched successfully",200)
        }catch(error){
            next(error);
        }
    }
    async increaseQuantity(req,res,next){
          const warehouseId = req.headers["x-warehouse-id"];
        try{
            const result=await addToCartService.increaseQuantity(req.user.user_id,req.params.cartItemId,warehouseId);
            return responseUtil.success(res,result,"item quantity increased ",200)

        }catch(error){
            next(error);
        }
    }
    async decreaseQuantity(req,res,next){
        try{
            const result = await addToCartService.decreaseQuantity(req.user.user_id,req.params.cartItemId);
           return responseUtil.success(res,result,"item quantity decrease ",200)

        }catch(error){
            next(error)
        }
    }

    // The bag a customer filled while signed out, added to their cart at sign-in. Answers with the merged cart.
    async mergeCart(req, res, next) {
        try {
            const warehouseId = req.headers["x-warehouse-id"];
            if (!warehouseId) {
                return responseUtil.error(res, "Choose a delivery location first", 400);
            }
            const result = await addToCartService.mergeCarts(req.user.user_id, req.body.items, warehouseId);
            return responseUtil.success(res, result, "Cart merged", 200);
        } catch (error) {
            next(error);
        }
    }

    async clearCart(req, res, next) {
        try {
            await addToCartService.clearCart(req.user.user_id);
            return responseUtil.success(res, null, "Cart cleared", 200);
        } catch (error) {
            next(error);
        }
    }
}

export default new addToCartController();
