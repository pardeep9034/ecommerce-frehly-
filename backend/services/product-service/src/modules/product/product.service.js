import slugMaker from "../../utils/slugMaker.js";
import ProductRepository from "../repository/product.repository.js";
import { generateSku } from "../../utils/helper.js";
import AppError from "../../utils/AppError.js";
import productImageRepository from "../repository/productImage.repository.js";
import { removeHostedImage } from "../../utils/imageStorage.js";
class ProductServices {


    // async checkProductAndVarientExists(productId,varientId){
    //     if(!productId || !varientId){
    //         return {
    //             success: false,
    //             statusCode: 500,
    //             message: "product or varient id missing",
    //           };
    //     }
    //     const product = await new ProductRepository().checkProductAndVarientExists(productId,varientId);
    //     if(!product){
    //         return {
    //             success: false,
    //             message: "product or varient not exist",
    //           };
    //     }
    //     return {
    //         success: true,
    //         data: product,
    //     };
    // }
    async getProductsBycategory(categoryId,limit,offset) {
        const { count, rows } = await ProductRepository.getProductsBycategory(categoryId,limit,offset);
        const currentPage = Math.floor(offset / limit) + 1;
        const totalPages = Math.ceil(count / limit);
        return {
          
                products: rows,
                pagination: {
                    totalItems: count,
                    totalPages,
                    currentPage,
                    limit,
                    hasNextPage: currentPage < totalPages,
                    hasPrevPage: currentPage > 1,
                },
            
        };
    }
    async getAllProducts(limit,offset,filters) {
        try{
      const { count, rows } = await  ProductRepository.getAllProducts(limit,offset,filters);
      const currentPage = Math.floor(offset / limit) + 1;
      const totalPages = Math.ceil(count / limit);
     return {
    
        products: rows,
        pagination: {
          totalItems: count,
          totalPages,
          currentPage,
          limit,
          hasNextPage: currentPage < totalPages,
          hasPrevPage: currentPage > 1,
        },
      
    };
    }catch(error){
        if (error instanceof AppError) throw error;
        throw new AppError(error.message,500)
    }
    }

    async searchProductsByName(search) {
        try {
            if (!search || !search.trim()) {
                throw new AppError("Search term is required", 400);
            }

            const products = await ProductRepository.searchProductsByName(search.trim());

            return products.map((product) => {
                const productData = product.toJSON ? product.toJSON() : product;
                const { variants, ...rest } = productData;

                return {
                    ...rest,
                    variantIds: Array.isArray(variants)
                        ? variants.map((variant) => variant.id)
                        : [],
                };
            });
        } catch (error) {
            if (error instanceof AppError) throw error;
            throw new AppError(error.message || "Failed to search products by name", 500);
        }
    }
    async getProductSelection(search, limit, offset) {
        try {
            const { count, rows } = await ProductRepository.getProductSelection(search, limit, offset);
            const currentPage = Math.floor(offset / limit) + 1;
            const totalPages = Math.ceil(count / limit);
            return {
                products: rows,
                pagination: {
                    totalItems: count,
                    totalPages,
                    currentPage,
                    limit,
                    hasNextPage: currentPage < totalPages,
                    hasPrevPage: currentPage > 1,
                },
            };
        } catch (error) {
            throw new AppError(error.message || "Failed to fetch product selection", 500);
        }
    }

    async getProductById(id, { storefront } = {}) {
        try{
            const product = await  ProductRepository.getProductById(id, { storefront });
            if (storefront && !product) throw new AppError("Product not found", 404);
            return product;
        }catch(error){
            if (error instanceof AppError) throw error;
            throw new AppError(error.message,500);
        }
    }
    async createProduct(productData) {
    try{
        const slug = await slugMaker(productData.name);
        const existing=await ProductRepository.findExisting(productData.name,slug);
        if(existing){
            throw new AppError("Product already exists", 409);
        }
        productData.slug=slug
        productData.sku=generateSku()
       
        const product = await ProductRepository.createProduct(productData);
        return product;
    }catch(error){
        if (error instanceof AppError) throw error;
        throw new AppError(error.message,500)
    }
    }
    
    async updateProduct(id, productData) {
        try{
            if(!id){
                throw new AppError("Product id is required", 400);
            }
            const productExists = await  ProductRepository.getProductById(id);
            if(!productExists){
                throw new AppError("Product not found", 404);
            }
            const slug = await slugMaker(productData.name);
            const existing=await ProductRepository.findExisting(productData.name,slug,id);
            if(existing){
                throw new AppError("Product already exists with same name", 409);
            }
            productData.slug=slug
           
            const product = await ProductRepository.updateProduct(id,productData);
            return product;
        }catch(error){
            if (error instanceof AppError) throw error;
            throw new AppError(error.message,500)
        }
    }
    async deleteProduct(id) {
       try{
        if(!id){
            throw new AppError("Product id is required", 400);
        }
        const productExists = await  ProductRepository.getProductById(id);
        if(!productExists){
            throw new AppError("Product not found", 404);
        }
        const images = await productImageRepository.findAll({ product_id: id }, { attributes: ["image_url"] });
        const product = await ProductRepository.deleteProduct(id); // its images go with it (ON DELETE CASCADE)
        for (const image of images) await removeHostedImage(image.image_url);
        return product;
       }catch(error){
           if (error instanceof AppError) throw error;
           throw new AppError(error.message,500)
       }
    }
    

};

export default new ProductServices()  ;