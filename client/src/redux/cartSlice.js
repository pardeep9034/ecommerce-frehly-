import { createSlice } from "@reduxjs/toolkit";
import { getToken, getTokenRole } from "@/lib/tokenStorage";
import { logout } from "./authSlice";

// Most of one pack a cart may hold; cart-service refuses more.
export const MAX_QUANTITY = 10;

// A line with an `id` is a server cart line; a guest pick (signed out) has none.
const getInitialCart = () => {
  try {
    const items = JSON.parse(localStorage.getItem("cart")) || [];
    // signed out, server lines belong to a session that has ended: keep only the guest picks
    return getTokenRole(getToken()) === "CUSTOMER" ? items : items.filter((item) => !item.id);
  } catch {
    return [];
  }
};

const save = (items) => localStorage.setItem("cart", JSON.stringify(items));
const findLine = (items, variant_id) => items.find((item) => item.variant_id === variant_id);

const cartSlice = createSlice({
  name: "cart",
  initialState: {
    items: getInitialCart()
  },

  reducers: {
    addToCart: (state, action) => {
      const newItem = action.payload;
      const existing = findLine(state.items, newItem.variant_id);

      if (existing) {
        existing.quantity = Math.min(MAX_QUANTITY, existing.quantity + (newItem.quantity || 1));
      } else {
        state.items.push({
          ...newItem,
          quantity: Math.min(MAX_QUANTITY, newItem.quantity || 1)
        });
      }
      save(state.items);
    },

    updateQuantity: (state, action) => {
      const { variant_id, quantity } = action.payload;
      const item = findLine(state.items, variant_id);
      if (item) {
        item.quantity = Math.min(MAX_QUANTITY, Math.max(1, quantity));
        save(state.items);
      }
    },

    removeFromCart: (state, action) => {
      state.items = state.items.filter((item) => item.variant_id !== action.payload.variant_id);
      save(state.items);
    },

    setCart: (state, action) => {
      state.items = action.payload;
      save(state.items);
    },

    clearCart: (state) => {
      state.items = [];
      localStorage.removeItem("cart");
    }
  },

  // signing out leaves no lines behind for the next person on this browser (they are safe in the server cart)
  extraReducers: (builder) => {
    builder.addCase(logout, (state) => {
      state.items = [];
      localStorage.removeItem("cart");
    });
  }
});

export const { addToCart, removeFromCart, updateQuantity, clearCart, setCart } = cartSlice.actions;
export default cartSlice.reducer;
