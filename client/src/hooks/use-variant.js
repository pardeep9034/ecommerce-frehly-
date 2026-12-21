import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import VariantApi from "@/apis/variantApi";

const useVariant = ({productId,variantIds=[],page=1,limit=100}) => {
  const queryClient = useQueryClient();

  // GET - fetch all variants for a product
  const {
    data: variantsData,
    isLoading,
    error,
  } = useQuery({
    queryKey: ["variants", productId, page, limit],
    queryFn: () => VariantApi.getAllVariants(productId, page, limit),
    enabled: !!productId,
  });
  const {
    data: variantInfoData,
  } = useQuery({
    queryKey: ["variantInfo", variantIds],
    queryFn: () => VariantApi.variantsInfo(variantIds),
     enabled:variantIds.length > 0
    
  });

  // POST - create variant
  const createMutation = useMutation({
    mutationFn: (data) => VariantApi.createVariant(productId, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["variants", productId] });
      // Invalidate the parent product to update any embedded variants if needed
      queryClient.invalidateQueries({ queryKey: ["product", productId] });
    },
  });

  // PUT - update variant
  const updateMutation = useMutation({
    mutationFn: ({ id, data }) => VariantApi.updateVariant(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["variants", productId] });
      queryClient.invalidateQueries({ queryKey: ["product", productId] });
    },
  });

  // DELETE - delete variant
  const deleteMutation = useMutation({
    mutationFn: (id) => VariantApi.deleteVariant(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["variants", productId] });
      queryClient.invalidateQueries({ queryKey: ["product", productId] });
    },
  });

  return {
    variants: variantsData?.data.variants || [],
    pagination: variantsData?.data?.pagination,
    variantInfo:variantInfoData?.data,
    isLoading,
    error,
    createVariant: createMutation,
    updateVariant: updateMutation,
    deleteVariant: deleteMutation,
  };
};

// Order items keep no picture, so it is read from the catalog: variant id -> current image (missing = none).
export const useVariantImages = (items = []) => {
  const variantIds = [...new Set(items.map((item) => Number(item.variant_id)))].sort((a, b) => a - b);
  const { data } = useQuery({
    queryKey: ["variantInfo", variantIds],
    queryFn: () => VariantApi.variantsInfo(variantIds),
    enabled: variantIds.length > 0,
  });
  return new Map((data?.data || []).filter((v) => v.image).map((v) => [Number(v.id), v.image]));
};

export default useVariant;
