import api from "./axiosInstance";

export const addToCartApi = async (cartItem) => {
    const response = await api.post("/cart/add", cartItem);
    return response.data;
}
export const getUserCart = async () => {
    const response = await api.get("/cart");
    return response.data;
}
// items: [{ variant_id, quantity }] picked while signed out; answers the merged cart plus `skipped` variant ids
export const mergeCartApi = async (items) => {
    const response = await api.post("/cart/merge", { items });
    return response.data;
}
export const increaseQuantityApi = async (cartItemId) => {
    const response = await api.patch(`/cart/item/${cartItemId}/increase-quantity`);
    return response.data;
}
export const decreaseQuantityApi = async (cartItemId) => {
    const response = await api.patch(`/cart/item/${cartItemId}/decrease-quantity`);
    return response.data;
}
export const removeCartItemApi = async (cartItemId) => {
    const response = await api.delete(`/cart/item/${cartItemId}`);
    return response.data;
}
export const clearCartApi = async () => {
    const response = await api.delete("/cart");
    return response.data;
}
