import React, { useState, useEffect } from "react";
import { X, MapPin, Building, Globe, Mail, LocateFixed } from "lucide-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useSelector } from "react-redux";
import { createAddress, updateAddress } from "../../apis/userApi";
import { getCurrentPoint } from "@/lib/geolocation";
import { mapsEnabled } from "@/lib/googleMaps";
import { notify } from "@/lib/notify";
import MapPinPicker from "./MapPinPicker";

// `prefill` seeds a new address (e.g. { postal_code } from the location picker); `onSaved` gets the saved address.
const AddressFormModal = ({ isOpen, onClose, initialData, prefill, onSaved }) => {
  const queryClient = useQueryClient();
  const [locating, setLocating] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);
  const [mapMounted, setMapMounted] = useState(false); // kept after the first open: one map load per form
  const deliveryPoint = useSelector((state) => state.location.current); // where the map starts for a new address
  const [formData, setFormData] = useState({
    full_name: "",
    phone: "",
    postal_code: "",
    state: "",
    city: "",
    country:"India",
    latitude:null,
    longitude:null,
    address_line_1: "",
    address_line_2: "",
    landmark: "",
    address_type: "HOME",
    delivery_instructions: "",
    is_default: false,
    is_active: true,
  });

  useEffect(() => {
    if (initialData) {
      setFormData({
        ...initialData,
        address_type: initialData.address_type || "HOME",
      });
    } else {
      setFormData({
        full_name: "",
        phone: "",
        postal_code: "",
        state: "",
        city: "",
        country:"India",
        latitude:null,
        longitude:null,
        delivery_instructions: "",
        address_line_1: "",
        address_line_2: "",
        landmark: "",
        address_type: "HOME",
        is_default: false,
        ...prefill,
      });
    }
  }, [initialData, isOpen]); // eslint-disable-line react-hooks/exhaustive-deps -- prefill is read when the form opens

  const pinned = formData.latitude != null && formData.longitude != null;
  const openMap = () => {
    setMapMounted(true);
    setMapOpen(true);
  };

  // No maps key: pin to where the customer is standing, the only point we can get.
  const pinHere = async () => {
    setLocating(true);
    try {
      const { lat, lng } = await getCurrentPoint();
      setFormData((prev) => ({ ...prev, latitude: lat, longitude: lng }));
    } catch (error) {
      notify.error(error.message);
    } finally {
      setLocating(false);
    }
  };

  const mutation = useMutation({
    mutationFn: (data) =>
      initialData
        ? updateAddress(initialData.id, data)
        : createAddress( data ),
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: ["addresses"] });
      onSaved?.(saved);
      onClose();
    },
    onError: (error) => {
      console.error("Address Error:", error);
    },
  });

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target;
    setFormData((prev) => ({
      ...prev,
      [name]: type === "checkbox" ? checked : value,
    }));
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (formData.latitude == null) return notify.error("Pin the address on the map first");
    // an edit starts from the saved row; the server refuses its id, owner and timestamps
    const { id, user_id, created_at, updated_at, ...data } = formData; // eslint-disable-line no-unused-vars
    mutation.mutate(data);
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      {/* Backdrop */}
      <div 
        className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm transition-opacity"
        onClick={onClose}
      />

      {/* Modal */}
      <div className="relative w-full max-w-2xl overflow-hidden rounded-[2.5rem] bg-white shadow-2xl animate-in zoom-in-95 duration-300">
        {/* Header */}
        <div className="relative bg-primary px-8 py-6 text-white overflow-hidden">
            <div className="absolute -right-10 -top-10 h-32 w-32 rounded-full bg-white/10 blur-2xl"></div>
            <div className="relative z-10 flex items-center justify-between">
                <div>
                    <h2 className="text-2xl font-black tracking-tight mb-1">
                    {initialData ? "Edit Address" : "Add New Address"}
                    </h2>
                    <p className="text-xs font-bold text-success/70 tracking-wider uppercase">
                    Provide accurate details for faster delivery
                    </p>
                </div>
                <button 
                    onClick={onClose}
                    className="rounded-full bg-white/10 p-2 hover:bg-white/20 transition-colors"
                >
                    <X className="h-5 w-5" />
                </button>
            </div>
        </div>

        {/* Content */}
        <div className="max-h-[70vh] overflow-y-auto p-8">
          <form id="addressForm" onSubmit={handleSubmit} className="space-y-6">
            
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {/* Full Name */}
                <div className="space-y-2">
                    <label className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-400 ml-1">Full Name</label>
                    <input
                        required
                        type="text"
                        name="full_name"
                        value={formData.full_name}
                        onChange={handleChange}
                        className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-bold text-slate-900 outline-none transition-all focus:border-primary focus:bg-white focus:ring-4 focus:ring-primary/10"
                        placeholder="John Doe"
                    />
                </div>

                {/* Phone */}
                <div className="space-y-2">
                    <label className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-400 ml-1">Mobile Number</label>
                    <input
                        required
                        type="tel"
                        name="phone"
                        value={formData.phone}
                        onChange={handleChange}
                        className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-bold text-slate-900 outline-none transition-all focus:border-primary focus:bg-white focus:ring-4 focus:ring-primary/10"
                        placeholder="10-digit mobile number"
                    />
                </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                {/* Pincode */}
                <div className="space-y-2">
                    <label className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-400 ml-1">Pincode</label>
                    <input
                        required
                        type="text"
                        name="postal_code"
                        value={formData.postal_code}
                        onChange={handleChange}
                        className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-bold text-slate-900 outline-none transition-all focus:border-primary focus:bg-white focus:ring-4 focus:ring-primary/10"
                        placeholder="e.g. 560001"
                    />
                </div>
                
                {/* City */}
                <div className="space-y-2">
                    <label className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-400 ml-1">City</label>
                    <input
                        required
                        type="text"
                        name="city"
                        value={formData.city}
                        onChange={handleChange}
                        className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-bold text-slate-900 outline-none transition-all focus:border-primary focus:bg-white focus:ring-4 focus:ring-primary/10"
                        placeholder="City / District"
                    />
                </div>

                {/* State */}
                <div className="space-y-2">
                    <label className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-400 ml-1">State</label>
                    <input
                        required
                        type="text"
                        name="state"
                        value={formData.state}
                        onChange={handleChange}
                        className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-bold text-slate-900 outline-none transition-all focus:border-primary focus:bg-white focus:ring-4 focus:ring-primary/10"
                        placeholder="State"
                    />
                </div>
            </div>

            {/* Address Line 1 */}
            <div className="space-y-2">
                <label className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-400 ml-1">Address Line 1 (House No, Building)</label>
                <input
                    required
                    type="text"
                    name="address_line_1"
                    value={formData.address_line_1}
                    onChange={handleChange}
                    className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-bold text-slate-900 outline-none transition-all focus:border-primary focus:bg-white focus:ring-4 focus:ring-primary/10"
                    placeholder="Flat, House no., Building, Company, Apartment"
                />
            </div>

            {/* Address Line 2 */}
            <div className="space-y-2">
                <label className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-400 ml-1">Address Line 2 (Area, Street)</label>
                <input
                    type="text"
                    name="address_line_2"
                    value={formData.address_line_2}
                    onChange={handleChange}
                    className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-bold text-slate-900 outline-none transition-all focus:border-primary focus:bg-white focus:ring-4 focus:ring-primary/10"
                    placeholder="Area, Street, Sector, Village"
                />
            </div>

            {/* Landmark */}
            <div className="space-y-2">
                <label className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-400 ml-1">Landmark (Optional)</label>
                <input
                    type="text"
                    name="landmark"
                    value={formData.landmark}
                    onChange={handleChange}
                    className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-bold text-slate-900 outline-none transition-all focus:border-primary focus:bg-white focus:ring-4 focus:ring-primary/10"
                    placeholder="E.g. near Apollo Hospital"
                />
            </div>

            {/* Map pin: required, it decides which store delivers */}
            <div className="flex flex-wrap items-center gap-3">
                <button
                    type="button"
                    onClick={mapsEnabled ? openMap : pinHere}
                    disabled={locating}
                    className="flex items-center gap-2 rounded-2xl border border-primary/30 bg-primary/5 px-4 py-2.5 text-xs font-black uppercase tracking-widest text-primary hover:bg-primary/10 transition-colors disabled:opacity-60"
                >
                    {mapsEnabled ? <MapPin className="h-4 w-4" /> : <LocateFixed className="h-4 w-4" />}
                    {locating ? "Locating..." : mapsEnabled ? (pinned ? "Move pin" : "Pin on map") : "I'm at this address"}
                </button>
                <span className={`text-xs font-bold ${pinned ? "text-primary" : "text-destructive"}`}>
                    {pinned ? "Location pinned ✓" : "Required: pin the exact spot so the nearest store delivers"}
                </span>
            </div>

            <div className="flex flex-col sm:flex-row gap-6 items-start sm:items-center justify-between pt-4 pb-2">
                {/* Address Type */}
                <div className="flex gap-4">
                    {["HOME", "WORK", "OTHER"].map((type) => (
                        <label key={type} className="flex items-center gap-2 cursor-pointer group">
                            <div className={`relative flex h-5 w-5 items-center justify-center rounded-full border-2 transition-all ${formData.address_type === type ? 'border-primary' : 'border-slate-300 group-hover:border-primary'}`}>
                                {formData.address_type === type && <div className="h-2.5 w-2.5 rounded-full bg-primary" />}
                            </div>
                            <input 
                                type="radio" 
                                name="address_type" 
                                value={type} 
                                className="hidden" 
                                onChange={handleChange} 
                            />
                            <span className={`text-xs font-black uppercase tracking-wider ${formData.address_type === type ? 'text-primary' : 'text-slate-500'}`}>{type}</span>
                        </label>
                    ))}
                </div>

                {/* Make Default */}
                <label className="flex items-center gap-3 cursor-pointer group">
                    <div className={`flex h-6 w-11 items-center rounded-full transition-colors ${formData.is_default ? 'bg-primary' : 'bg-slate-200'}`}>
                        <div className={`h-5 w-5 rounded-full bg-white shadow-sm transition-transform duration-300 ${formData.is_default ? 'translate-x-5' : 'translate-x-[2px]'}`} />
                    </div>
                    <input
                        type="checkbox"
                        name="is_default"
                        checked={formData.is_default}
                        onChange={handleChange}
                        className="hidden"
                    />
                    <span className="text-xs font-black text-slate-700 tracking-wide">Set as default</span>
                </label>
            </div>
          </form>
        </div>

        {/* Footer */}
        <div className="bg-slate-50 border-t border-slate-100 p-6 flex items-center justify-end gap-4">
            <button
                type="button"
                onClick={onClose}
                className="rounded-2xl px-6 py-3.5 text-xs font-black uppercase tracking-widest text-slate-500 hover:bg-slate-200 transition-colors"
                disabled={mutation.isPending}
            >
                Cancel
            </button>
            <button
                form="addressForm"
                type="submit"
                disabled={mutation.isPending || !pinned}
                className="rounded-2xl bg-primary px-8 disabled:opacity-50 py-3.5 text-xs font-black uppercase tracking-widest text-white hover:bg-primary/90 hover:shadow-xl hover:shadow-success/20 active:scale-95 transition-all outline-none"
            >
                {mutation.isPending ? "Saving..." : "Save Address"}
            </button>
        </div>

      </div>
      {mapMounted && (
        <MapPinPicker
          open={mapOpen}
          start={pinned
            ? { lat: Number(formData.latitude), lng: Number(formData.longitude) }
            : deliveryPoint?.lat != null ? { lat: deliveryPoint.lat, lng: deliveryPoint.lng } : null}
          title="Pin this address"
          confirmLabel="Use this spot"
          onConfirm={({ lat, lng }) => {
            setFormData((prev) => ({ ...prev, latitude: lat, longitude: lng }));
            setMapOpen(false);
          }}
          onClose={() => setMapOpen(false)}
        />
      )}
    </div>
  );
};

export default AddressFormModal;
