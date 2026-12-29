import React, { useState, useMemo } from "react";
import { useSelector } from "react-redux";
import { 
  Plus, 
  Minus, 
  Trash2, 
  ShoppingBag, 
  ArrowRight, 
  Truck, 
  ShieldCheck, 
  ChevronRight,
  MapPin,
  CheckCircle2,
  CreditCard,
  History
} from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import AddressFormModal from "@/components/freshly/AddressFormModal";
import useAddress from "@/hooks/use-address";
import AddressCard from "@/components/freshly/AddressCard";
import AuthDialog from "@/components/freshly/AuthDialog";
import { useQuery } from "@tanstack/react-query";
import { getProfile } from '@/apis/authApi';
import { useCart } from "@/hooks/use-addToCart";
import useOrder from "@/hooks/use-order";
import { openRazorpayCheckout } from "@/lib/razorpay";
import OrderApi from "@/apis/orderApi";
import useDeliveryLocation from "@/hooks/use-deliveryLocation";
import deliveryZoneApi from "@/apis/deliveryZoneApi";


const CartPage = () => {
  const navigate = useNavigate();
  const cartItems = useSelector((state) => state.cart.items);
  const { addresses, isLoading: addressLoading } = useAddress();
  const [addressModalOpen, setAddressModalOpen] = useState(false);
  const [step, setStep] = useState(1); // 1: Cart, 2: Address, 3: Payment
  const [authOpen, setAuthOpen] = useState(false);
  const [selectedAddress, setSelectedAddress] = useState(null);
  const [pinAddress, setPinAddress] = useState(null); // a saved address being pinned before it can be used
  // "UPI" = pay online in Razorpay's window (the customer can still pick card or netbanking there)
  const [paymentMethod, setPaymentMethod] = useState("UPI");
  const cart = useCart();
  const token = localStorage.getItem("token");
  const { location, choose: chooseLocation } = useDeliveryLocation();
  // Until the customer picks one, checkout starts at the address their delivery location came from.
  const activeAddress = selectedAddress ?? addresses?.find((address) => address.id === location?.address_id) ?? null;
  // The order goes to the store serving its address, so picking an address moves the delivery location there.
  const selectAddress = (address) => {
    // No pin: only the pincode would pick the store (lowest id, not nearest), so it gets pinned first.
    if (address.latitude == null) return setPinAddress(address);
    setSelectedAddress(address);
    // also when the location came from this address before it had a pin (pincode only)
    if (address.id !== location?.address_id || location?.lat == null) chooseLocation.mutate({ address });
  };
  const addressNotServed = activeAddress && location?.address_id === activeAddress.id && !location.serviceable;
  const canUseAddress = activeAddress && activeAddress.latitude != null && !addressNotServed && !chooseLocation.isPending;

    const { data: profile, isLoading } = useQuery({
      queryKey: ["profile"],
      queryFn: async () => {
        const res = await getProfile();
        return res;
      },
      enabled: !!token,
    });
    const {
  placeOrder,
} = useOrder();

  // A pack switched off in the catalog since it was added (server lines only); checkout would refuse it.
  const unavailableCount = cartItems.filter((item) => item.available === false).length;

  // Price Calculations
  const subtotal = useMemo(() =>
    cartItems.filter((item) => item.available !== false).reduce((sum, item) => sum + (item.price * item.quantity), 0),
    [cartItems]
  );
  
  // Fee rules of the zone serving the delivery location, read again here: the saved location keeps whatever the zone
  // said when it was picked. The order service works the same numbers out on its own and charges those.
  // Prices include GST, so nothing is added for tax.
  const { data: freshZone } = useQuery({
    queryKey: ["serviceability", location?.pincode, location?.lat, location?.lng],
    queryFn: () =>
      deliveryZoneApi.checkServiceability({
        pincode: location.pincode ?? undefined,
        lat: location.lat ?? undefined,
        lng: location.lng ?? undefined,
      }),
    enabled: !!location,
  });
  const zone = freshZone ?? location;
  const served = !!zone?.serviceable;
  const minimumOrder = served ? Number(zone.minimum_order_amount || 0) : 0;
  const freeAbove = served && zone.free_delivery_above != null ? Number(zone.free_delivery_above) : null;
  const belowMinimum = cartItems.length > 0 && subtotal < minimumOrder;
  // null = no zone yet, so no fee to show
  const deliveryFee = !served ? null
    : cartItems.length === 0 || (freeAbove != null && subtotal >= freeAbove) ? 0
    : Number(zone.delivery_fee || 0);
  const total = subtotal + (deliveryFee ?? 0);

  const createOrder = () => {
    placeOrder.mutate(
      { cart_id: cartItems[0].cart_id, address_id: activeAddress.id, payment_method: paymentMethod },
      {
        onSuccess: (result) => {
          const { order, payment_session } = result.data;

          if (payment_session?.provider_session_id) {
            openRazorpayCheckout({
              paymentSession: payment_session,
              profile,
              // paid or not, the order page shows what the server found out from Razorpay
              onDone: () => OrderApi.verifyPayment(order.id).catch(() => {}).finally(() => navigate(`/orders/${order.id}`))
            });
          } else {
            // COD — already PLACED/paid server-side, nothing more to do.
            navigate(`/orders/${order.id}`);
          }
        }
      }
    );
  };

  if (cartItems.length === 0 && step === 1) {
    return (
      <div className="flex min-h-[70vh] flex-col items-center justify-center p-6 text-center">
        <div className="mb-8 rounded-full bg-orange-50 p-10 animate-bounce">
          <ShoppingBag className="h-16 w-16 text-orange-500" />
        </div>
        <h2 className="text-3xl font-black text-slate-900 tracking-tight">Your cart is feeling organic...ly light!</h2>
        <p className="mt-4 max-w-md text-base font-medium text-slate-500 leading-relaxed">
          Looks like you haven't added any fresh essentials yet. Explore our sustainable products and start your healthy journey today.
        </p>
        <Link 
          to="/shop" 
          className="mt-10 inline-flex items-center gap-2 rounded-full bg-primary px-8 py-4 text-sm font-black uppercase tracking-widest text-white shadow-2xl shadow-success/30 transition-all hover:scale-105 hover:bg-primary/90 active:scale-95"
        >
          Start Shopping
          <ArrowRight className="h-4 w-4" />
        </Link>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-muted pb-24 pt-8">
      <div className="mx-auto max-w-screen-xl px-4 sm:px-6 lg:px-8">
        
        {/* Stepper */}
        <div className="mb-12 flex items-center justify-center">
          <div className="flex w-full max-w-2xl items-center justify-between relative">
            {/* Background Line */}
            <div className="absolute top-1/2 left-0 w-full h-0.5 bg-slate-200 -translate-y-1/2 z-0" />
            <div 
              className="absolute top-1/2 left-0 h-0.5 bg-primary -translate-y-1/2 z-0 transition-all duration-500" 
              style={{ width: `${((step - 1) / 2) * 100}%` }}
            />

            {[
              { id: 1, label: "My Cart", icon: ShoppingBag },
              { id: 2, label: "Shipping", icon: MapPin },
              { id: 3, label: "Payment", icon: CreditCard }
            ].map((s) => (
              <div key={s.id} className="relative z-10 flex flex-col items-center group">
                <div 
                  className={`flex h-12 w-12 items-center justify-center rounded-full border-4 transition-all duration-500 ${
                    step >= s.id 
                      ? "bg-primary border-primary text-white shadow-lg shadow-success/20" 
                      : "bg-white border-slate-200 text-slate-400 group-hover:border-slate-300"
                  }`}
                >
                  {step > s.id ? <CheckCircle2 className="h-6 w-6" /> : <s.icon className="h-5 w-5" />}
                </div>
                <span className={`mt-3 text-xs font-black uppercase tracking-widest transition-colors ${
                  step >= s.id ? "text-primary" : "text-slate-400"
                }`}>
                  {s.label}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-12 lg:grid-cols-12 lg:items-start">
          
          {/* Main Content Area */}
          <div className="lg:col-span-8">
            
            {step === 1 && (
              <div className="space-y-6">
                <div className="flex items-center justify-between pb-4 border-b border-slate-200">
                  <h1 className="text-2xl font-black text-slate-900 tracking-tight">Shopping Bag <span className="text-slate-400">({cartItems.length})</span></h1>
                  <button onClick={cart.clear} className="text-xs font-black uppercase tracking-widest text-destructive hover:text-destructive transition-colors">Clear Bag</button>
                </div>

                <div className="grid grid-cols-1 gap-4">
                  {cartItems.map((item) => (
                    <div 
                      key={`${item.product_id}-${item.variant_id}`}
                      className="group relative flex gap-4 rounded-[2rem] border border-slate-100 bg-white p-4 transition-all hover:border-success/30 hover:shadow-xl hover:shadow-success/5 sm:gap-6 sm:p-6"
                    >
                      {/* Product Image */}
                      <div className="h-24 w-24 shrink-0 overflow-hidden rounded-2xl bg-slate-50 sm:h-32 sm:w-32">
                        <img 
                          src={item.image || "/placeholder.png"} 
                          alt={item.name} 
                          className="h-full w-full object-contain p-2 transition-transform duration-500 group-hover:scale-110"
                        />
                      </div>

                      {/* Product Details */}
                      <div className="flex flex-1 flex-col justify-between py-1">
                        <div>
                          <div className="flex items-start justify-between">
                            <h3 className="text-sm font-black text-slate-900 sm:text-lg tracking-tight group-hover:text-primary transition-colors text-left">{item.product_name}</h3>
                            <button 
                              onClick={() => cart.remove(item)}
                              aria-label={`Remove ${item.product_name || "item"}`}
                              className="rounded-full p-2 text-slate-400 transition-all hover:bg-destructive hover:text-accent-foreground"
                            >
                              <Trash2 className="h-5 w-5" />
                            </button>
                          </div>
                          <p className="mt-1 text-[10px] font-black uppercase tracking-widest text-primary/60 text-left">{item.variant_name}</p>
                          {item.available === false && (
                            <p className="mt-1 text-xs font-bold text-destructive text-left">No longer available. Remove it to check out.</p>
                          )}
                        </div>

                        <div className="mt-4 flex items-center justify-between">
                          <div className="flex items-center gap-1 rounded-xl border border-slate-100 bg-slate-50 p-1 shadow-inner">
                            <button
                              onClick={() => cart.change(item, -1)}
                              aria-label="Remove one"
                              className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-900 transition-all hover:bg-white hover:text-primary hover:shadow-sm"
                            >
                              <Minus className="h-3.5 w-3.5" />
                            </button>
                            <span className="w-8 text-center text-xs font-black text-slate-900">{item.quantity}</span>
                            <button 
                              onClick={() => cart.change(item, 1)}
                              disabled={item.available === false}
                              aria-label="Add one more"
                              className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-900 transition-all hover:bg-white hover:text-primary hover:shadow-sm"
                            >
                              <Plus className="h-3.5 w-3.5" />
                            </button>
                          </div>
                          <p className="text-lg font-black text-slate-900">₹{item.price * item.quantity}</p>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {step === 2 && (
              <div className="space-y-8 animate-in fade-in slide-in-from-bottom-8 duration-500">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-left">
                  <div>
                    <h2 className="text-3xl font-black text-slate-900 tracking-tighter">Delivery Address</h2>
                    <p className="mt-1 text-sm font-bold text-slate-400">Where should we send your fresh items?</p>
                  </div>
                  <button onClick={()=>{setAddressModalOpen(true)}} className="flex items-center gap-2 rounded-full bg-primary px-6 py-3 text-[10px] font-black uppercase tracking-widest text-white hover:bg-primary/90 transition-all shadow-xl shadow-success/10">
                    <Plus className="h-4 w-4" />
                    New Address
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2">
                  {addressLoading ? (
                    Array(2).fill(0).map((_, i) => (
                      <div key={i} className="h-48 skeleton-shimmer rounded-[2rem]" />
                    ))
                  ) : addresses?.length > 0 ? (
                    addresses.map(address => (
                      <div 
                        key={address.id} 
                        onClick={() => selectAddress(address)}
                        className={`cursor-pointer transition-all ${activeAddress?.id === address.id ? "scale-[1.02]" : ""}`}
                      >
                         <AddressCard 
                            type={address.address_type} 
                            isDefault={address.is_default} 
                            name={address.full_name}
                            address={`${address.address_line_1} ${address.address_line_2 || ''}`}
                            city={address.city}
                            state={address.state}
                            pincode={address.postal_code}
                            phone={address.phone}
                            isSelected={activeAddress?.id === address.id}
                        />
                        {address.latitude == null && (
                          <p className="mt-2 text-xs font-bold text-destructive text-left">No map pin yet. Tap to pin it and deliver here.</p>
                        )}
                      </div>
                    ))
                  ) : (
                    <div className="col-span-full py-16 text-center rounded-[2.5rem] border-4 border-dashed border-slate-100">
                      <p className="text-slate-400 font-bold">No saved addresses found.</p>
                    </div>
                  )}
                </div>
                {addressNotServed && (
                  <p role="alert" className="rounded-2xl bg-orange-50 px-4 py-3 text-left text-sm font-bold text-orange-700">
                    We don't deliver to this address yet. Pick another address.
                  </p>
                )}
              </div>
            )}

            {step === 3 && (
              <div className="animate-in fade-in slide-in-from-bottom-8 duration-500 p-8 rounded-[2.5rem] border border-slate-100 bg-white text-center">
                 <div className="mx-auto mb-6 flex h-20 w-20 items-center justify-center rounded-full bg-success">
                    <History className="h-10 w-10 text-primary animate-spin-slow" />
                 </div>
                 <h2 className="text-2xl font-black text-slate-900 tracking-tight">How would you like to pay?</h2>
                 <fieldset className="mx-auto mt-6 mb-8 grid max-w-md gap-3 text-left">
                    <legend className="sr-only">Payment method</legend>
                    {[
                      { value: "UPI", label: "Pay online", hint: "UPI, card or netbanking in a secure Razorpay window, no redirect" },
                      { value: "COD", label: "Cash on delivery", hint: "Pay the rider in cash or by UPI at your door" },
                    ].map((option) => (
                      <label
                        key={option.value}
                        className={`flex cursor-pointer items-start gap-3 rounded-2xl border p-4 transition-colors ${paymentMethod === option.value ? "border-primary bg-primary/5" : "border-slate-200"}`}
                      >
                        <input
                          type="radio"
                          name="payment_method"
                          value={option.value}
                          checked={paymentMethod === option.value}
                          onChange={() => setPaymentMethod(option.value)}
                          className="mt-1 accent-primary"
                        />
                        <span>
                          <span className="block text-sm font-black text-slate-900">{option.label}</span>
                          <span className="block text-xs font-medium text-slate-500">{option.hint}</span>
                        </span>
                      </label>
                    ))}
                 </fieldset>
                   <button
                      disabled={!canUseAddress || belowMinimum || placeOrder.isPending}
                      onClick={createOrder}
                      className="w-full flex h-14 items-center justify-center gap-3 rounded-full bg-primary px-8 text-sm font-black uppercase tracking-widest text-white shadow-xl shadow-success/20 transition-all hover:bg-primary/90 hover:scale-[1.02] active:scale-95 group disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:scale-100"
                    >
                      Place Order
                      <ChevronRight className="h-5 w-5" />
                    </button>
              </div>
            )}

          </div>

          {/* Right Sidebar - Summary */}
          <div className="lg:col-span-4 lg:sticky lg:top-32">
            <div className="overflow-hidden rounded-[2.5rem] border border-slate-100 bg-white shadow-2xl shadow-slate-200/50">
              <div className="p-8">
                <h2 className="text-xl font-black text-slate-900 tracking-tight mb-8 text-left">Order Summary</h2>
                
                <div className="space-y-4">
                  <div className="flex justify-between text-sm font-bold text-slate-500">
                    <span>Bag Subtotal</span>
                    <span className="text-slate-900">₹{subtotal}</span>
                  </div>
                  <div className="flex justify-between text-sm font-bold text-slate-500">
                    <span>Delivery Fee</span>
                    <span className={deliveryFee === 0 ? "text-success" : "text-slate-900"}>
                      {deliveryFee == null ? "Set your location" : deliveryFee === 0 ? "FREE" : `₹${deliveryFee}`}
                    </span>
                  </div>
                </div>

                {belowMinimum && (
                   <div className="mt-6 rounded-2xl bg-red-50 p-4 border border-red-100 text-left">
                      <p className="text-xs font-bold text-red-700 leading-tight">
                        Minimum order is ₹{minimumOrder}. Add <span className="font-black">₹{Math.ceil(minimumOrder - subtotal)}</span> more to checkout.
                      </p>
                   </div>
                )}

                {!belowMinimum && deliveryFee > 0 && freeAbove != null && (
                   <div className="mt-6 rounded-2xl bg-orange-50 p-4 border border-orange-100 text-left">
                      <p className="text-[10px] font-black uppercase tracking-widest text-orange-600 flex items-center gap-2">
                         <Truck className="h-3 w-3" />
                         Pro Tip
                      </p>
                      <p className="mt-1 text-xs font-bold text-orange-700 leading-tight">
                        Add <span className="font-black underline">₹{Math.ceil(freeAbove - subtotal)}</span> more for FREE delivery.
                      </p>
                   </div>
                )}

                <div className="mt-8 border-t border-slate-100 pt-8">
                  <div className="flex items-center justify-between">
                    <span className="text-lg font-black text-slate-900">Order Total</span>
                    <span className="text-2xl font-black text-primary">₹{total}</span>
                  </div>
                </div>

                <div className="mt-8 space-y-4">
                  {step === 1 && (
                    <button 
                      // signed out: log in or sign up in a popup, then carry on to the address step
                      onClick={() => (token ? setStep(2) : setAuthOpen(true))}
                      disabled={belowMinimum || unavailableCount > 0}
                      className="w-full flex h-14 items-center justify-center gap-3 rounded-full bg-primary px-8 text-sm font-black uppercase tracking-widest text-white shadow-xl shadow-success/20 transition-all hover:bg-primary/90 hover:scale-[1.02] active:scale-95 group disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:scale-100"
                    >
                      Checkout Now
                      <ArrowRight className="h-5 w-5 transition-transform group-hover:translate-x-1" />
                    </button>
                  )}
                  
                  {step === 2 && (
                    <button 
                      disabled={!canUseAddress || belowMinimum}
                      onClick={() => setStep(3)}
                      className="w-full flex h-14 items-center justify-center gap-3 rounded-full bg-primary px-8 text-sm font-black uppercase tracking-widest text-white shadow-xl shadow-success/20 transition-all hover:bg-primary/90 hover:scale-[1.02] active:scale-95 group disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:scale-100"
                    >
                      Proceed to Payment
                      <ChevronRight className="h-5 w-5" />
                    </button>
                  )}

                  <div className="flex items-center justify-center gap-6 mt-6">
                    <ShieldCheck className="h-5 w-5 text-slate-300" />
                    <p className="text-[10px] font-bold text-slate-400 text-center leading-tight">
                      Secure encrypted checkout with 256-bit SSL protection
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {step > 1 && (
              <button 
                onClick={() => setStep(step - 1)}
                className="mt-6 w-full text-center text-xs font-black uppercase tracking-widest text-slate-400 hover:text-slate-900 transition-colors"
              >
                Go back to {step === 2 ? "Bag" : "Shipping"}
              </button>
            )}
          </div>
          
        </div>
      </div>
        <AddressFormModal 
        isOpen={addressModalOpen || Boolean(pinAddress)}
        onClose={() => { setAddressModalOpen(false); setPinAddress(null); }}
        initialData={pinAddress}
        prefill={location?.pincode ? { postal_code: location.pincode } : undefined}
        onSaved={(address) => address?.id && selectAddress(address)}
        onSuccess={() => {
          setAddressModalOpen(false);
          // Optionally, you can refetch addresses here if needed
        }}
        userId={profile?.id}
      />
      <AuthDialog
        open={authOpen}
        onOpenChange={setAuthOpen}
        onSignedIn={() => {
          setAuthOpen(false);
          setStep(2);
        }}
      />
    </div>
    
  );
  
};

export default CartPage;