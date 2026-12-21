import React from 'react'
import { ChevronRight, Loader2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useStorefrontProducts } from "@/hooks/use-product";
import ShopProductCard from './ShopProductCard';

// "New arrivals": the 8 newest products on sale (the list comes newest first). Real "popular" needs order counts.
export const PopularProducts = () => {
    const { products: all, isLoading, error } = useStorefrontProducts();
    const products = all.slice(0, 8);

    if (isLoading) {
        return (
          <div className="mx-auto max-w-screen-2xl px-4 py-12 sm:px-6 lg:px-8">
            <div className="flex items-center justify-center py-20">
              <Loader2 className="h-10 w-10 animate-spin text-primary" />
            </div>
          </div>
        )
    }

    if (error) {
        return (
          <div className="mx-auto max-w-screen-2xl px-4 py-12 text-center text-destructive font-medium">
            Failed to load new arrivals.
          </div>
        )
    }

  return (
    <section className="w-full py-4 lg:py-12">
      <div className="mx-auto max-w-screen-2xl px-3 sm:px-6 lg:px-8">
        <div className="mb-8 flex items-end justify-between">
          <div>
            <h2 className="text-sm font-black text-foreground sm:text-4xl tracking-tight">New Arrivals</h2>
            <div className="mt-1.5 h-1 w-8 rounded-full bg-success"></div>
          </div>
          <Link 
            to="/shop" 
            className="group flex items-center gap-1 text-[10px] font-black text-primary hover:text-success transition-all"
          >
            View All
            <ChevronRight className="h-3 w-3 transition-transform group-hover:translate-x-1" />
          </Link>
        </div>

        <div className="grid grid-cols-3 gap-3 sm:gap-6 md:grid-cols-3 lg:grid-cols-4">
          {products.map((product) => (
            <ShopProductCard key={product.id} product={product} />
          ))}
        </div>
      </div>
    </section>
  )
}
