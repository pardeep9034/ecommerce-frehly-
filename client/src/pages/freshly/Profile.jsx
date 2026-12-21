import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  getProfile,
  updateProfile,
  requestPhoneChangeOtp,
  changePassword,
  logoutOtherDevices,
  forgotPassword,
  logoutAndReload,
} from '@/apis/authApi';
import { setDefaultAddress } from '@/apis/userApi';
import AddressFormModal from '@/components/freshly/AddressFormModal';
import OtpModal from '@/components/freshly/OtpModal';
import OtpPage from '@/components/freshly/OtpPage';
import EnterNewPasswordModal from '@/components/freshly/EnterNewPasswordModal';
import useAddress from '@/hooks/use-address';
import { getToken } from '@/lib/tokenStorage';
import { notify } from '@/lib/notify';

import {
  User,
  MapPin,
  ShoppingBag,
  LogOut,
  Plus,
  CheckCircle2,
  MapPinned,
  ShieldCheck,
} from 'lucide-react';

const INPUT = "w-full rounded-[1.5rem] bg-slate-50 px-6 py-4 text-sm font-bold text-slate-900 border border-slate-200 outline-none focus:border-primary focus:bg-white";
const PRIMARY_BTN = "rounded-full bg-primary px-8 py-4 text-[10px] font-black uppercase tracking-widest text-white hover:bg-primary/90 transition-all disabled:opacity-60";
const PLAIN_BTN = "rounded-full border border-slate-200 bg-white px-8 py-4 text-[10px] font-black uppercase tracking-widest text-slate-700 hover:border-primary hover:text-primary transition-all disabled:opacity-60";
const EMPTY_PASSWORDS = { current: '', next: '', confirm: '' };

const Profile = () => {
  const [activeTab, setActiveTab] = useState('personal');
  const [isAddressModalOpen, setIsAddressModalOpen] = useState(false);
  const [currentAddress, setCurrentAddress] = useState(null);
  const [isOtpModalOpen, setIsOtpModalOpen] = useState(false);
  const [showEnterPasswordModal, setShowEnterPasswordModal] = useState(false);
  // Personal info editing; a new mobile number first needs the code sent to it.
  const [form, setForm] = useState(null);
  const [otp, setOtp] = useState({ sentTo: null, code: '' });
  const [passwords, setPasswords] = useState(EMPTY_PASSWORDS);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { addresses, isLoading: isAddressesLoading, deleteAddress } = useAddress();

  // Same key as the Navbar, so a saved name shows there at once.
  const { data: profile, isLoading } = useQuery({
    queryKey: ["profile"],
    queryFn: getProfile,
    enabled: !!getToken(),
  });

  const mobileChanged = !!form && form.phone !== profile?.phone;
  const codeSent = mobileChanged && otp.sentTo === form.phone;

  const sendCode = useMutation({
    mutationFn: (phone) => requestPhoneChangeOtp(phone),
    onSuccess: (result, phone) => {
      setOtp({ sentTo: phone, code: '' });
      // The code only comes back in development (SMS prints to the server log).
      notify.success(result?.data?.otp ? `Code sent (dev: ${result.data.otp})` : `Code sent to +91 ${phone}`);
    },
    onError: (error) => notify.apiError(error, "Couldn't send the code"),
  });

  const saveProfile = useMutation({
    mutationFn: () => updateProfile({
      first_name: form.first_name.trim(),
      last_name: form.last_name.trim(),
      email: form.email.trim(),
      ...(mobileChanged && { phone: form.phone, otp: otp.code.trim() }),
    }),
    onSuccess: (fresh) => {
      queryClient.setQueryData(["profile"], fresh);
      setForm(null);
      notify.success("Profile saved");
    },
    onError: (error) => notify.apiError(error, "Couldn't save your profile"),
  });

  const updatePassword = useMutation({
    mutationFn: () => changePassword(passwords.current, passwords.next),
    onSuccess: ({ data }) => {
      setPasswords(EMPTY_PASSWORDS);
      const n = data?.signed_out_sessions;
      notify.success(n ? `Password changed. Signed out of ${n} other device${n === 1 ? "" : "s"}.` : "Password changed");
    },
    onError: (error) => notify.apiError(error, "Couldn't change the password"),
  });

  const signOutOthers = useMutation({
    mutationFn: logoutOtherDevices,
    onSuccess: (result) => notify.success(result.message),
    onError: (error) => notify.apiError(error, "Couldn't sign out the other devices"),
  });

  // Forgot password: a code to their own mobile, then a new password.
  const forgot = useMutation({
    mutationFn: () => forgotPassword(profile.phone),
    onSuccess: () => setIsOtpModalOpen(true),
    onError: (error) => notify.apiError(error, "Couldn't send the code"),
  });

  const setDefaultMutation = useMutation({
    mutationFn: (addressId) => setDefaultAddress(addressId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["addresses"] }),
    onError: (error) => notify.apiError(error, "Couldn't change the default address"),
  });

  const startEdit = () => {
    setForm({
      first_name: profile.first_name || '',
      last_name: profile.last_name || '',
      email: profile.email || '',
      phone: profile.phone || '',
    });
    setOtp({ sentTo: null, code: '' });
  };

  const onSaveProfile = (event) => {
    event.preventDefault();
    if (mobileChanged && !codeSent) return sendCode.mutate(form.phone);
    saveProfile.mutate();
  };

  const onChangePassword = (event) => {
    event.preventDefault();
    if (passwords.next !== passwords.confirm) return notify.error("The new passwords don't match");
    updatePassword.mutate();
  };

  const onDeleteAddress = (address) => {
    if (!window.confirm(`Delete the ${address.address_type.toLowerCase()} address at ${address.address_line_1}?`)) return;
    deleteAddress.mutate(address.id, { onError: (error) => notify.apiError(error, "Couldn't delete the address") });
  };

  const openAddModal = () => {
    setCurrentAddress(null);
    setIsAddressModalOpen(true);
  };

  const openEditModal = (address) => {
    setCurrentAddress(address);
    setIsAddressModalOpen(true);
  };

  const tabs = [
    { id: 'personal', label: 'Personal Info', icon: User },
    { id: 'address', label: 'My Addresses', icon: MapPin },
    { id: 'orders', label: 'My Orders', icon: ShoppingBag, path: '/orders' },
    { id: 'security', label: 'Account Security', icon: ShieldCheck },
  ];

  if (!getToken()) {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center px-4 py-16 text-center">
        <div className="mb-4 rounded-full bg-gray-50 p-6 text-gray-400">
          <User className="h-12 w-12" />
        </div>
        <h3 className="text-xl font-bold text-gray-900">Log in to see your profile</h3>
        <p className="mt-2 text-gray-500">Your details, addresses and security settings show up here once you're logged in.</p>
        <Link
          to="/phone-login"
          className="mt-8 rounded-xl bg-primary px-8 py-3 text-sm font-bold text-white transition-colors hover:bg-primary/90"
        >
          Log in
        </Link>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-4">
          <div className="h-12 w-12 animate-spin rounded-full border-4 border-primary border-t-transparent shadow-lg"></div>
          <p className="text-sm font-black text-primary uppercase tracking-[0.2em] animate-pulse">Loading Profile...</p>
        </div>
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-muted p-4 text-center">
        <h2 className="text-xl font-bold text-gray-900">Couldn't load your profile</h2>
        <p className="mt-2 text-gray-600">Please refresh the page or log in again.</p>
      </div>
    );
  }

  const initials = `${profile.first_name?.[0] ?? ''}${profile.last_name?.[0] ?? ''}`;

  return (
    <div className="min-h-screen bg-background py-12 lg:py-24">
      <div className="mx-auto max-w-screen-xl px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col lg:flex-row gap-8 items-start">

          {/* Sidebar */}
          <aside className="w-full lg:w-80 shrink-0 sticky lg:top-32">
            <div className="overflow-hidden rounded-[3rem] bg-white shadow-2xl shadow-slate-200/60 border border-white">
              <div className="relative bg-primary p-10 text-center text-white overflow-hidden">
                <div className="absolute -right-10 -top-10 h-32 w-32 rounded-full bg-white/5 blur-2xl"></div>
                <div className="absolute -left-10 -bottom-10 h-32 w-32 rounded-full bg-yellow-400/10 blur-2xl"></div>

                <div className="relative mx-auto mb-6 h-28 w-28">
                  <div className="flex h-full w-full items-center justify-center rounded-[2.5rem] bg-white/10 text-4xl font-black backdrop-blur-xl border-2 border-white/20 shadow-2xl">
                    {initials || <User className="h-12 w-12" />}
                  </div>
                </div>
                <h2 className="text-2xl font-black tracking-tighter leading-none mb-1">{profile.first_name} {profile.last_name}</h2>
                <p className="text-xs font-bold text-white/70 mt-2">+91 {profile.phone}</p>
              </div>

              <nav className="p-4 space-y-1">
                {tabs.map((tab) => (
                  <button
                    key={tab.id}
                    onClick={() => {
                        if(tab.path) navigate(tab.path);
                        else setActiveTab(tab.id);
                    }}
                    className={`group flex w-full items-center gap-4 rounded-[1.5rem] px-6 py-4 text-sm font-black transition-all ${
                      activeTab === tab.id
                        ? "bg-primary text-white shadow-2xl shadow-success/20"
                        : "text-slate-500 hover:bg-slate-50 hover:text-primary"
                    }`}
                  >
                    <tab.icon className={`h-5 w-5 transition-transform group-hover:scale-110 ${activeTab === tab.id ? "text-yellow-400" : "text-slate-400 group-hover:text-primary"}`} />
                    {tab.label}
                  </button>
                ))}

                <div className="my-6 h-px bg-slate-100 mx-4"></div>

                <button
                  onClick={() => logoutAndReload()}
                  className="group flex w-full items-center gap-4 rounded-[1.5rem] px-6 py-5 text-sm font-black text-rose-500 hover:bg-rose-50 transition-all border border-transparent hover:border-rose-100"
                >
                  <LogOut className="h-5 w-5 transition-transform group-hover:-translate-x-1" />
                  Logout Account
                </button>
              </nav>
            </div>
          </aside>

          {/* Main Content Area */}
          <main className="flex-1 w-full">
            <div className="rounded-[3.5rem] bg-white p-8 lg:p-16 shadow-2xl shadow-slate-200/60 border border-white min-h-[700px]">

              {activeTab === 'personal' && (
                <div className="animate-in fade-in slide-in-from-bottom-8 duration-700">
                  <div className="mb-12 flex flex-col sm:flex-row sm:items-end justify-between gap-6">
                    <div>
                      <div className="inline-flex items-center gap-2 rounded-full bg-success px-4 py-1.5 text-[10px] font-black uppercase tracking-widest text-white mb-4">
                        <User className="h-3.5 w-3.5 fill-primary" />
                        Account Details
                      </div>
                      <h2 className="text-4xl font-black text-slate-900 tracking-tighter">Personal Information</h2>
                      <p className="text-base font-bold text-slate-400 mt-3 leading-relaxed max-w-md">Update your profile details and manage how you appear on the platform.</p>
                    </div>
                    {!form && (
                      <button onClick={startEdit} className="rounded-full bg-slate-900 px-8 py-4 text-[10px] font-black uppercase tracking-widest text-white hover:bg-primary hover:scale-105 active:scale-95 transition-all shadow-xl shadow-slate-900/10">
                        Edit Profile
                      </button>
                    )}
                  </div>

                  {form ? (
                    <form onSubmit={onSaveProfile} className="grid grid-cols-1 md:grid-cols-2 gap-x-10 gap-y-8">
                      <Field label="First Name">
                        <input className={INPUT} required minLength={2} maxLength={50} value={form.first_name}
                          onChange={(e) => setForm({ ...form, first_name: e.target.value })} />
                      </Field>
                      <Field label="Last Name">
                        <input className={INPUT} maxLength={50} value={form.last_name}
                          onChange={(e) => setForm({ ...form, last_name: e.target.value })} />
                      </Field>
                      <Field label="Email Address">
                        <input className={INPUT} type="email" value={form.email}
                          onChange={(e) => setForm({ ...form, email: e.target.value })} />
                      </Field>
                      <Field label="Mobile Number">
                        <input className={INPUT} required inputMode="numeric" pattern="[0-9]{10}" maxLength={10} title="10-digit mobile number"
                          value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value.replace(/\D/g, '') })} />
                      </Field>
                      {codeSent && (
                        <Field label={`Code sent to +91 ${form.phone}`}>
                          <input className={INPUT} required inputMode="numeric" pattern="[0-9]{4,8}" maxLength={8} autoComplete="one-time-code"
                            value={otp.code} onChange={(e) => setOtp({ ...otp, code: e.target.value.replace(/\D/g, '') })} />
                        </Field>
                      )}
                      <div className="md:col-span-2 flex flex-wrap gap-3">
                        <button type="submit" disabled={sendCode.isPending || saveProfile.isPending} className={PRIMARY_BTN}>
                          {mobileChanged && !codeSent ? "Send code to new number" : "Save changes"}
                        </button>
                        <button type="button" onClick={() => setForm(null)} className={PLAIN_BTN}>Cancel</button>
                      </div>
                    </form>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-x-10 gap-y-8">
                      <InfoCard label="First Name" value={profile.first_name || "N/A"} />
                      <InfoCard label="Last Name" value={profile.last_name || "N/A"} />
                      <InfoCard label="Email Address" value={profile.email || "N/A"} isVerified={profile.email_verified} />
                      <InfoCard label="Phone Number" value={profile.phone || "N/A"} isVerified={profile.phone_verified} />
                    </div>
                  )}
                </div>
              )}

              {activeTab === 'address' && (
                <div className="animate-in fade-in slide-in-from-bottom-8 duration-700">
                  <div className="mb-12 flex flex-col sm:flex-row sm:items-end justify-between gap-6">
                    <div>
                      <div className="inline-flex items-center gap-2 rounded-full bg-orange-50 px-4 py-1.5 text-[10px] font-black uppercase tracking-widest text-orange-600 mb-4">
                        <MapPin className="h-3.5 w-3.5 fill-orange-600" />
                        Saved Locations
                      </div>
                      <h2 className="text-4xl font-black text-slate-900 tracking-tighter">My Addresses</h2>
                      <p className="text-base font-bold text-slate-400 mt-3 leading-relaxed max-w-md">Manage your delivery locations for faster checkout experience.</p>
                    </div>
                    <button
                      onClick={openAddModal}
                      className="flex items-center gap-2 rounded-full bg-primary px-8 py-4 text-[10px] font-black uppercase tracking-widest text-white hover:bg-primary/90 hover:scale-105 active:scale-95 transition-all shadow-2xl shadow-success/30"
                    >
                      <Plus className="h-4 w-4" />
                      Add New Address
                    </button>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                    {addresses?.map(address => (
                      <AddressCard
                        key={address.id}
                        type={address.address_type}
                        isDefault={address.is_default}
                        name={address.full_name}
                        address={`${address.address_line_1} ${address.address_line_2 || ''}`}
                        city={address.city}
                        state={address.state}
                        pincode={address.postal_code}
                        phone={address.phone}
                        onEdit={() => openEditModal(address)}
                        onDelete={() => onDeleteAddress(address)}
                        onSetDefault={() => setDefaultMutation.mutate(address.id)}
                      />
                    ))}
                    {!isAddressesLoading && addresses?.length === 0 && (
                      <div className="col-span-1 md:col-span-2 text-center py-20 border-4 border-dashed border-slate-200 rounded-[2.5rem]">
                        <p className="text-slate-400 font-bold">No saved addresses found. Add one to get started!</p>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {activeTab === 'security' && (
                <div className="animate-in fade-in slide-in-from-bottom-8 duration-700">
                  <div className="mb-12">
                    <div className="inline-flex items-center gap-2 rounded-full bg-success px-4 py-1.5 text-[10px] font-black uppercase tracking-widest text-white mb-4">
                      <ShieldCheck className="h-3.5 w-3.5" />
                      Security
                    </div>
                    <h2 className="text-4xl font-black text-slate-900 tracking-tighter">Account Security</h2>
                    <p className="text-base font-bold text-slate-400 mt-3 leading-relaxed max-w-md">It's a good idea to use a strong password that you don't use elsewhere.</p>
                  </div>

                  <form onSubmit={onChangePassword} className="grid grid-cols-1 md:grid-cols-2 gap-x-10 gap-y-8">
                    <Field label="Current Password">
                      <input className={INPUT} type="password" required autoComplete="current-password" value={passwords.current}
                        onChange={(e) => setPasswords({ ...passwords, current: e.target.value })} />
                    </Field>
                    <div className="hidden md:block" />
                    <Field label="New Password">
                      <input className={INPUT} type="password" required minLength={8} maxLength={100} autoComplete="new-password"
                        title="At least 8 characters, with a letter and a number" value={passwords.next}
                        onChange={(e) => setPasswords({ ...passwords, next: e.target.value })} />
                    </Field>
                    <Field label="Confirm New Password">
                      <input className={INPUT} type="password" required autoComplete="new-password" value={passwords.confirm}
                        onChange={(e) => setPasswords({ ...passwords, confirm: e.target.value })} />
                    </Field>
                    <div className="md:col-span-2 flex flex-wrap items-center gap-4">
                      <button type="submit" disabled={updatePassword.isPending} className={PRIMARY_BTN}>Change password</button>
                      <button type="button" disabled={forgot.isPending} onClick={() => forgot.mutate()}
                        className="text-xs font-black text-primary underline underline-offset-4">
                        Forgot it, or never set one?
                      </button>
                    </div>
                  </form>

                  <div className="mt-16 rounded-[2.5rem] bg-slate-50 p-10 border border-slate-100">
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-8">
                      <div className="max-w-md">
                        <h3 className="text-xl font-black text-slate-900 mb-2">Signed in somewhere else?</h3>
                        <p className="text-sm text-slate-500 font-bold leading-relaxed">Sign out every other phone and browser. This device stays signed in.</p>
                      </div>
                      <button type="button" disabled={signOutOthers.isPending} onClick={() => signOutOthers.mutate()} className={PLAIN_BTN}>
                        Sign out other devices
                      </button>
                    </div>
                  </div>
                </div>
              )}

            </div>
          </main>
        </div>
      </div>

      <AddressFormModal
        isOpen={isAddressModalOpen}
        onClose={() => setIsAddressModalOpen(false)}
        initialData={currentAddress}
      />
      <OtpModal open={isOtpModalOpen} onClose={() => setIsOtpModalOpen(false)}>
        <OtpPage
          onSuccess={() => { setIsOtpModalOpen(false); setShowEnterPasswordModal(true); }}
          phone={profile.phone}
          type="FORGOT_PASSWORD"
        />
      </OtpModal>
      {/* A reset ends every session, this one included, so sign in again with the new password. */}
      <EnterNewPasswordModal
        open={showEnterPasswordModal}
        onClose={() => setShowEnterPasswordModal(false)}
        onDone={() => logoutAndReload("/login")}
      />
    </div>
  );
};

const Field = ({ label, children }) => (
  <label className="space-y-3 block">
    <span className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-400 ml-1">{label}</span>
    {children}
  </label>
);

const InfoCard = ({ label, value, isVerified }) => (
  <div className="space-y-3 group">
    <label className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-400 ml-1 transition-colors group-hover:text-primary">{label}</label>
    <div className="flex items-center justify-between gap-4 rounded-[1.5rem] bg-slate-50 px-8 py-5 border border-slate-100 transition-all hover:bg-white hover:border-primary/30 hover:shadow-xl hover:shadow-slate-200/40">
      <span className="text-sm font-black text-slate-900">{value}</span>
      {isVerified && (
        <div className="flex items-center gap-1.5 rounded-full bg-success px-3 py-1">
            <CheckCircle2 className="h-3 w-3 text-yellow-300" />
            <span className="text-[8px] font-black uppercase tracking-wider text-yellow-300">Verified</span>
        </div>
      )}
    </div>
  </div>
);

const AddressCard = ({ type, isDefault, name, address, city, state, pincode, phone, onEdit, onDelete, onSetDefault }) => (
  <div className={`relative rounded-[2.5rem] p-8 border-4 transition-all duration-500 overflow-hidden group ${isDefault ? 'border-primary bg-success/10' : 'border-slate-50 bg-white hover:border-slate-100 hover:shadow-2xl shadow-slate-200/40'}`}>
    {isDefault && (
      <div className="absolute right-0 top-0 rounded-bl-[1.5rem] bg-primary px-6 py-2 shadow-2xl">
          <span className="text-[8px] font-black uppercase tracking-[0.2em] text-white">Default</span>
      </div>
    )}

    <div className="absolute -right-10 -bottom-10 h-32 w-32 rounded-full bg-slate-100/50 blur-2xl group-hover:scale-150 transition-transform duration-700"></div>

    <div className="flex items-center gap-4 mb-8">
      <div className={`flex h-12 w-12 items-center justify-center rounded-2xl shadow-inner transition-all duration-500 ${isDefault ? 'bg-primary text-white' : 'bg-slate-100 text-slate-400 group-hover:bg-primary group-hover:text-white'}`}>
        <MapPinned className="h-6 w-6" />
      </div>
      <h3 className="text-lg font-black text-slate-900 tracking-tight leading-none">{type}</h3>
    </div>

    <div className="space-y-2 relative z-10">
      <p className="text-base font-black text-slate-900 tracking-tight">{name}</p>
      <p className="text-sm font-bold text-slate-500 leading-relaxed max-w-[220px]">{address}, {city}, {state} - {pincode}</p>
      <div className="flex items-center gap-2 mt-4 text-xs font-black text-primary">
          <span className="px-2 py-0.5 rounded bg-primary/10">TEL</span>
          {phone}
      </div>
    </div>

    <div className="mt-10 flex items-center justify-between relative z-10">
        <div className="flex items-center gap-6">
            <button onClick={onEdit} className="text-[10px] font-black uppercase tracking-[0.2em] text-primary hover:text-success transition-colors">Edit</button>
            <button onClick={onDelete} className="text-[10px] font-black uppercase tracking-[0.2em] text-rose-500 hover:text-rose-700 transition-colors">Delete</button>
        </div>
        {!isDefault && <button onClick={onSetDefault} className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-400 hover:text-primary">Set Default</button>}
    </div>
  </div>
);

export default Profile;
