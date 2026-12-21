import api from "./axiosInstance";
import { MULTIPART } from "./documentForm";

const ProductImageApi = {
    // One JPEG/PNG/WebP (5 MB) for a product image or brand logo. Answers the public URL of the stored WebP.
    // onProgress gets 0-100 while the file goes up.
    async uploadFile(file, onProgress){
        const form = new FormData();
        form.append("file", file);
        const response = await api.post("/product-image/upload", form, {
            ...MULTIPART,
            onUploadProgress: (event) => onProgress?.(Math.round((event.loaded / (event.total || file.size)) * 100)),
        });
        return response.data.data.url;
    },
    async getImagesByProductId(productId){
        const response = await api.get(`/product-image/product/${productId}`);
        return response.data;
    },
    async addImage(data){
        const response = await api.post("/product-image", data);
        return response.data;
    },
    async deleteImage(id){
        const response = await api.delete(`/product-image/${id}`);
        return response.data;
    },
    async setPrimaryImage(id){
        const response = await api.patch(`/product-image/${id}/set-primary`);
        return response.data;
    }
};

export default ProductImageApi;
