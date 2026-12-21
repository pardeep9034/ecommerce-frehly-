import { useMutation } from "@tanstack/react-query";
import { useDispatch, useSelector } from "react-redux";
import { useNavigate } from "react-router-dom";
import {
  addToCartApi,
  getUserCart,
  mergeCartApi,
  increaseQuantityApi,
  decreaseQuantityApi,
  removeCartItemApi,
  clearCartApi,
} from "@/apis/cartApi";
import { notify } from "@/lib/notify";
import { openLocationPicker } from "@/redux/locationSlice";
import { addToCart, updateQuantity, removeFromCart, clearCart, setCart, MAX_QUANTITY } from "@/redux/cartSlice";

const TOO_MANY = `You can add up to ${MAX_QUANTITY} of an item`;

// Puts the signed-in customer's server cart on screen.
export const loadServerCart = async (dispatch) => {
  const response = await getUserCart();
  dispatch(setCart(response.data.items));
};

// Right after a customer signs in: add the bag they filled while signed out to their account, then show the merged
// cart. The sign-in itself already worked, so a failure here is a toast, never a login error.
export const syncCartAfterLogin = async (dispatch, cartItems) => {
  const picks = cartItems
    .filter((item) => !item.id)
    .map(({ variant_id, quantity }) => ({ variant_id, quantity: Math.min(quantity, MAX_QUANTITY) }));
  try {
    if (!picks.length) return await loadServerCart(dispatch);
    const { data } = await mergeCartApi(picks);
    dispatch(setCart(data.items));
    if (data.skipped.length) {
      notify.info(`${data.skipped.length} item${data.skipped.length === 1 ? " isn't" : "s aren't"} available at your store, so we left ${data.skipped.length === 1 ? "it" : "them"} out of your bag`);
    }
  } catch (error) {
    notify.apiError(error, "Couldn't add your bag to your account");
    await loadServerCart(dispatch).catch(() => {});
  }
};

// "Order again": an order's items go back in the bag through the sign-in merge, so a pack that's off sale or out of
// stock at the customer's store is skipped and each line is capped at what the store has. Then opens the cart.
export const useOrderAgain = () => {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const location = useSelector((state) => state.location.current);

  return useMutation({
    mutationFn: async (order) => {
      if (!location?.serviceable) {
        dispatch(openLocationPicker());
        throw Object.assign(new Error("Choose a delivery location first"), { needsLocation: true });
      }
      const items = (order.items || []).slice(0, 50).map((item) => ({
        variant_id: Number(item.variant_id),
        quantity: Math.min(Math.max(1, Math.round(Number(item.quantity))), MAX_QUANTITY),
      }));
      const { data } = await mergeCartApi(items);
      dispatch(setCart(data.items));
      return { asked: new Set(items.map((item) => item.variant_id)).size, skipped: data.skipped.length };
    },
    onSuccess: ({ asked, skipped }) => {
      if (skipped === asked) return notify.info("None of these items are available at your store right now");
      if (skipped) notify.info(`${skipped} item${skipped === 1 ? " isn't" : "s aren't"} available right now, so we left ${skipped === 1 ? "it" : "them"} out`);
      else notify.success("Added to your bag");
      navigate("/cart");
    },
    onError: (error) => {
      if (error.needsLocation) {
        notify.info(location ? "We don't deliver to this location yet" : "Choose a delivery location first");
        return;
      }
      notify.apiError(error, "Couldn't add these items to your bag");
    },
  });
};

// The one way screens change the cart. Signed out, it lives in this browser only and is merged at sign-in. Signed in,
// each change is shown at once, sent to cart-service, and the cart is then read back, which also undoes a change the
// server refused.
export const useCart = () => {
  const dispatch = useDispatch();
  const signedIn = useSelector((state) => state.auth.isAuthenticated);
  const location = useSelector((state) => state.location.current);
  const items = useSelector((state) => state.cart.items);

  const server = useMutation({
    mutationFn: (call) => call(),
    onError: (error) => notify.apiError(error, "Couldn't update your bag"),
    onSettled: () => loadServerCart(dispatch).catch(() => {}),
  });

  // item: { product_id, variant_id, product_name, variant_name, image, price, quantity }
  const add = useMutation({
    mutationFn: async (item) => {
      // The cart belongs to one store, so it needs a location that a store serves.
      if (!location?.serviceable) {
        dispatch(openLocationPicker());
        throw Object.assign(new Error("Choose a delivery location first"), { needsLocation: true });
      }
      const have = items.find((line) => line.variant_id === item.variant_id)?.quantity || 0;
      if (have + item.quantity > MAX_QUANTITY) throw Object.assign(new Error(TOO_MANY), { tooMany: true });

      if (!signedIn) return dispatch(addToCart(item));
      await addToCartApi({ variant_id: item.variant_id, quantity: item.quantity });
      await loadServerCart(dispatch);
    },
    onSuccess: () => notify.success("Added to cart"),
    onError: (error) => {
      if (error.needsLocation) {
        notify.info(location ? "We don't deliver to this location yet" : "Choose a delivery location first");
        return;
      }
      if (error.tooMany) return notify.info(TOO_MANY);
      notify.apiError(error, "Could not add item to cart");
    },
  });

  const change = (item, delta) => {
    const quantity = item.quantity + delta;
    if (quantity > MAX_QUANTITY) return notify.info(TOO_MANY);
    dispatch(quantity < 1 ? removeFromCart(item) : updateQuantity({ variant_id: item.variant_id, quantity }));
    // the server drops the line when it reaches 0
    if (signedIn) server.mutate(() => (delta > 0 ? increaseQuantityApi(item.id) : decreaseQuantityApi(item.id)));
  };

  const remove = (item) => {
    dispatch(removeFromCart(item));
    if (signedIn) server.mutate(() => removeCartItemApi(item.id));
  };

  const clear = () => {
    dispatch(clearCart());
    if (signedIn) server.mutate(clearCartApi);
  };

  return { add, change, remove, clear };
};
