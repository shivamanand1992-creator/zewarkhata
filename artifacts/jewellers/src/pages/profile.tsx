import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import {
  getProfile,
  getGetProfileUrl,
  useUpsertProfile,
} from "@workspace/api-client-react";
import Layout from "@/components/layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { Building2, Save, Image as ImageIcon, X } from "lucide-react";

const MAX_LOGO_BYTES = 300 * 1024; // 300KB raw file size, before base64 encoding
const ALLOWED_LOGO_TYPES = ["image/png", "image/jpeg"];

const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

const INDIAN_STATES = [
  "Andhra Pradesh",
  "Arunachal Pradesh",
  "Assam",
  "Bihar",
  "Chhattisgarh",
  "Goa",
  "Gujarat",
  "Haryana",
  "Himachal Pradesh",
  "Jharkhand",
  "Karnataka",
  "Kerala",
  "Madhya Pradesh",
  "Maharashtra",
  "Manipur",
  "Meghalaya",
  "Mizoram",
  "Nagaland",
  "Odisha",
  "Punjab",
  "Rajasthan",
  "Sikkim",
  "Tamil Nadu",
  "Telangana",
  "Tripura",
  "Uttar Pradesh",
  "Uttarakhand",
  "West Bengal",
  // Union Territories
  "Andaman and Nicobar Islands",
  "Chandigarh",
  "Dadra and Nagar Haveli and Daman and Diu",
  "Delhi",
  "Jammu and Kashmir",
  "Ladakh",
  "Lakshadweep",
  "Puducherry",
];

const profileSchema = z.object({
  shopName: z.string().min(1, "Shop name is required"),
  shopAddress: z.string().min(1, "Address is required"),
  gstNumber: z
    .string()
    .min(1, "GST number is required")
    .refine((v) => GSTIN_REGEX.test(v.toUpperCase()), "Invalid GSTIN format (e.g. 07AABCS1429B1ZP)"),
  upiId: z.string().min(1, "UPI ID is required"),
  state: z.string().min(1, "State is required"),
  phone: z.string().optional(),
  email: z.string().optional(),
  logoUrl: z.string().optional(),
});

type ProfileForm = z.infer<typeof profileSchema>;

export default function Profile() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [logoError, setLogoError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const { data: profile, isLoading } = useQuery({
    queryKey: [getGetProfileUrl()],
    queryFn: () => getProfile(),
  });

  const {
    register,
    handleSubmit,
    reset,
    control,
    setValue,
    watch,
    formState: { errors, isDirty },
  } = useForm<ProfileForm>({
    resolver: zodResolver(profileSchema),
    defaultValues: {
      shopName: "",
      shopAddress: "",
      gstNumber: "",
      upiId: "",
      state: "",
      phone: "",
      email: "",
      logoUrl: "",
    },
  });

  const logoUrl = watch("logoUrl");

  // Tracks whether the profile-loaded reset() below has run yet. Used to key
  // the state <Select> so it fully remounts once (rather than receiving an
  // externally-changed `value` prop on an already-mounted instance) — Radix
  // Select doesn't reliably pick up a controlled value set this way and was
  // silently clearing it back to "" right after reset() set it correctly,
  // making the state field impossible to keep across a page reload.
  const [formReady, setFormReady] = useState(false);

  useEffect(() => {
    if (profile) {
      reset({
        shopName: profile.shopName,
        shopAddress: profile.shopAddress,
        gstNumber: profile.gstNumber,
        upiId: profile.upiId,
        state: profile.state,
        phone: profile.phone ?? "",
        email: profile.email ?? "",
        logoUrl: profile.logoUrl ?? "",
      });
      setFormReady(true);
    }
  }, [profile, reset]);

  const handleLogoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // allow re-selecting the same file later
    if (!file) return;

    setLogoError(null);
    if (!ALLOWED_LOGO_TYPES.includes(file.type)) {
      setLogoError("Logo must be a PNG or JPEG image");
      return;
    }
    if (file.size > MAX_LOGO_BYTES) {
      setLogoError("Logo must be under 300KB");
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      setValue("logoUrl", reader.result as string, { shouldDirty: true });
    };
    reader.onerror = () => setLogoError("Failed to read image");
    reader.readAsDataURL(file);
  };

  const removeLogo = () => {
    setValue("logoUrl", "", { shouldDirty: true });
    setLogoError(null);
  };

  const { mutate: upsertProfile, isPending } = useUpsertProfile({
    mutation: {
      onSuccess: (data) => {
        queryClient.setQueryData([getGetProfileUrl()], data);
        toast({ title: "Shop profile saved successfully" });
        reset({
          shopName: data.shopName,
          shopAddress: data.shopAddress,
          gstNumber: data.gstNumber.toUpperCase(),
          upiId: data.upiId,
          state: data.state,
          phone: data.phone ?? "",
          email: data.email ?? "",
          logoUrl: data.logoUrl ?? "",
        });
      },
      onError: () => {
        toast({ title: "Failed to save profile", variant: "destructive" });
      },
    },
  });

  const onSubmit = (data: ProfileForm) => {
    upsertProfile({
      data: {
        shopName: data.shopName,
        shopAddress: data.shopAddress,
        gstNumber: data.gstNumber.toUpperCase(),
        upiId: data.upiId,
        state: data.state,
        phone: data.phone || undefined,
        email: data.email || undefined,
        // Always send logoUrl (even ""), unlike the other optional fields —
        // an omitted key would leave a previously-saved logo in place server
        // side instead of clearing it (PUT /profile spreads parsed.data
        // directly into the DB update).
        logoUrl: data.logoUrl ?? "",
      },
    });
  };

  return (
    <Layout>
      <div className="max-w-2xl space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Shop Profile</h1>
          <p className="text-muted-foreground text-sm mt-0.5">
            This information appears on your invoices and PDFs
          </p>
        </div>

        <div className="bg-card border rounded-lg p-6">
          <div className="flex items-center gap-3 mb-5">
            <div className="bg-primary/10 p-2 rounded-lg text-primary">
              <Building2 className="h-5 w-5" />
            </div>
            <h2 className="font-semibold">Business Details</h2>
          </div>

          {isLoading ? (
            <div className="space-y-4">
              {[...Array(6)].map((_, i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </div>
          ) : (
            <form onSubmit={handleSubmit(onSubmit)} className="space-y-5">
              <div className="space-y-1.5">
                <Label>Shop Logo (optional)</Label>
                <p className="text-xs text-muted-foreground">
                  Shown on your invoice PDFs. PNG or JPEG, under 300KB.
                </p>
                <div className="flex items-center gap-3">
                  {logoUrl ? (
                    <img
                      src={logoUrl}
                      alt="Shop logo preview"
                      className="h-16 w-16 object-contain rounded border bg-white"
                    />
                  ) : (
                    <div className="h-16 w-16 flex items-center justify-center rounded border border-dashed text-muted-foreground">
                      <ImageIcon className="h-6 w-6" />
                    </div>
                  )}
                  <div className="flex flex-col gap-1.5">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/png,image/jpeg"
                      onChange={handleLogoChange}
                      className="hidden"
                      id="logo-upload"
                    />
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => fileInputRef.current?.click()}
                      >
                        {logoUrl ? "Change" : "Upload"} Logo
                      </Button>
                      {logoUrl && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="text-muted-foreground"
                          onClick={removeLogo}
                        >
                          <X className="h-3.5 w-3.5 mr-1" />
                          Remove
                        </Button>
                      )}
                    </div>
                    {logoError && (
                      <p className="text-xs text-destructive">{logoError}</p>
                    )}
                  </div>
                </div>
              </div>

              <Separator />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="shopName">
                    Shop Name <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    id="shopName"
                    placeholder="ZewarKhata"
                    {...register("shopName")}
                  />
                  {errors.shopName && (
                    <p className="text-xs text-destructive">{errors.shopName.message}</p>
                  )}
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="state">
                    State <span className="text-destructive">*</span>
                  </Label>
                  <Controller
                    name="state"
                    control={control}
                    render={({ field }) => (
                      <Select
                        key={formReady ? "ready" : "loading"}
                        value={field.value}
                        onValueChange={field.onChange}
                      >
                        <SelectTrigger id="state">
                          <SelectValue placeholder="Select state…" />
                        </SelectTrigger>
                        <SelectContent>
                          {INDIAN_STATES.map((s) => (
                            <SelectItem key={s} value={s}>
                              {s}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  />
                  {errors.state && (
                    <p className="text-xs text-destructive">{errors.state.message}</p>
                  )}
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="shopAddress">
                  Shop Address <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="shopAddress"
                  placeholder="123 Jewellers Market, City"
                  {...register("shopAddress")}
                />
                {errors.shopAddress && (
                  <p className="text-xs text-destructive">{errors.shopAddress.message}</p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="gstNumber">
                    GST Number <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    id="gstNumber"
                    placeholder="22AAAAA0000A1Z5"
                    className="font-mono uppercase"
                    {...register("gstNumber")}
                  />
                  {errors.gstNumber && (
                    <p className="text-xs text-destructive">{errors.gstNumber.message}</p>
                  )}
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="upiId">
                    UPI ID <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    id="upiId"
                    placeholder="yourshop@upi"
                    {...register("upiId")}
                  />
                  {errors.upiId && (
                    <p className="text-xs text-destructive">{errors.upiId.message}</p>
                  )}
                </div>
              </div>

              <Separator />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="phone">Phone (optional)</Label>
                  <Input
                    id="phone"
                    placeholder="+91 98765 43210"
                    {...register("phone")}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="email">Email (optional)</Label>
                  <Input
                    id="email"
                    type="email"
                    placeholder="info@yourshop.com"
                    {...register("email")}
                  />
                </div>
              </div>

              <div className="flex justify-end pt-2">
                <Button type="submit" disabled={isPending || !isDirty}>
                  <Save className="h-4 w-4 mr-2" />
                  {isPending ? "Saving…" : "Save Profile"}
                </Button>
              </div>
            </form>
          )}
        </div>
      </div>
    </Layout>
  );
}
