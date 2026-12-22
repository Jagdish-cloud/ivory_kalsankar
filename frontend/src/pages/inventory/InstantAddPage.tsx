import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Camera, ScanBarcode, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { SelectField, TextAreaField, TextField } from "@/components/ui/Field";
import { useToast } from "@/components/ui/Toast";
import { useAuth } from "@/context/AuthContext";
import { uploadImages, useCategories, useInstantAdd, useNextInstantSku, type InstantAddPayload } from "@/features/inventory/api";
import { hsnForProductCategory, PRODUCT_CATEGORY_OPTIONS } from "@/features/inventory/addSku/saree/productCategoryHsn";
import { extractErrorMessage } from "@/lib/apiClient";

/** Marks a Kalsankar OS product category in the Ivory Lace dropdown (Ivory categories use their id as the value). */
const KOS_PREFIX = "kos:";

/**
 * Instant Add: scan (or type) a barcode, enter the price and product category - optionally a photo and a note - and the
 * item exists with 1 piece in stock. Everything else is completed later through the normal edit form.
 */
export function InstantAddPage() {
  const toast = useToast();
  const navigate = useNavigate();
  const { user } = useAuth();
  const isSaree = user?.store.chain === "KALSANKAR_OS";
  const { data: categories = [] } = useCategories();
  const { data: next } = useNextInstantSku();
  const instantAdd = useInstantAdd();

  const barcodeRef = useRef<HTMLInputElement>(null);
  const priceRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [barcode, setBarcode] = useState("");
  const [price, setPrice] = useState("");
  const [category, setCategory] = useState("");
  const [note, setNote] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    barcodeRef.current?.focus();
  }, []);

  // Release the preview object URL when the photo changes or the page closes.
  useEffect(() => {
    if (!file) {
      setPreview(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const valid = Number(price) > 0 && category !== "";
  const saving = busy || instantAdd.isPending;

  async function submit() {
    if (!valid || saving) return;
    setBusy(true);
    try {
      const payload: InstantAddPayload = {
        barcode: barcode.trim() || null,
        price: Number(price),
        note: note.trim() || null,
        ...(isSaree
          ? { productCategory: category, hsnCode: hsnForProductCategory(category) || null }
          : category.startsWith(KOS_PREFIX)
            ? { productCategory: category.slice(KOS_PREFIX.length), hsnCode: hsnForProductCategory(category.slice(KOS_PREFIX.length)) || null }
            : { categoryId: category }),
      };
      if (file) {
        const [uploaded] = await uploadImages([file]);
        payload.images = [{ url: uploaded.url, imageType: "Front", sortOrder: 0, documentId: uploaded.documentId }];
      }
      const product = await instantAdd.mutateAsync(payload);
      const variant = product.variants[0];
      toast.success(`Added ${variant?.skuCode ?? "item"}`);
      // Straight to the barcode sticker page: preview first, then it asks whether to print.
      if (variant) navigate(`/inventory/barcode-labels?ids=${variant.id}&from=instant-add`);
      else navigate(`/inventory/products/${product.id}`);
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not add the item"));
      barcodeRef.current?.focus();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <Card>
        <h2 className="text-lg font-bold text-ink-900">Instant Add</h2>
        <p className="mt-1 text-sm text-ink-500">
          Scan the barcode, set the price and product category, and save. The item starts with 1 piece in stock, you then preview and print its barcode sticker, and the rest of the details can be edited later.
        </p>

        <form
          className="mt-5 grid gap-4 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <div className="relative sm:col-span-2">
            <TextField
              ref={barcodeRef}
              label="Barcode"
              value={barcode}
              placeholder="Scan the barcode (leave empty to use the SKU ID)"
              className="pl-9"
              onChange={(e) => setBarcode(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  priceRef.current?.focus();
                }
              }}
            />
            <ScanBarcode className="pointer-events-none absolute bottom-2.5 left-3 h-4 w-4 text-brand-400" />
          </div>

          <TextField label="SKU ID" value={next?.sku ?? "Auto"} readOnly disabled hint="Generated automatically when you save" />

          <TextField
            ref={priceRef}
            label="Price (incl. GST)"
            required
            inputMode="decimal"
            value={price}
            onChange={(e) => setPrice(e.target.value.replace(/[^\d.]/g, ""))}
          />

          <div className="sm:col-span-2">
            <SelectField label="Product category" required value={category} onChange={(e) => setCategory(e.target.value)} placeholder="Select product category">
              {isSaree ? (
                PRODUCT_CATEGORY_OPTIONS.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))
              ) : (
                <>
                  <optgroup label="Ivory Lace">
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Kalsankar OS">
                    {PRODUCT_CATEGORY_OPTIONS.map((c) => (
                      <option key={c} value={`${KOS_PREFIX}${c}`}>
                        {c}
                      </option>
                    ))}
                  </optgroup>
                </>
              )}
            </SelectField>
          </div>

          <div className="sm:col-span-2">
            <span className="mb-1.5 block text-xs font-semibold text-ink-700">Image</span>
            <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            <div className="flex items-center gap-3">
              <Button type="button" variant="secondary" onClick={() => fileRef.current?.click()}>
                <Camera className="h-4 w-4" /> {file ? "Change image" : "Add image"}
              </Button>
              {preview && (
                <div className="relative h-14 w-14 overflow-hidden rounded-lg border border-brand-100">
                  <img src={preview} alt="Selected" className="h-full w-full object-cover" />
                  <button
                    type="button"
                    aria-label="Remove image"
                    className="absolute right-0 top-0 rounded-bl bg-black/60 p-0.5 text-white"
                    onClick={() => {
                      setFile(null);
                      if (fileRef.current) fileRef.current.value = "";
                    }}
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="sm:col-span-2">
            <TextAreaField label="Note" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
          </div>

          <div className="flex justify-end sm:col-span-2">
            <Button type="submit" disabled={!valid || saving}>
              {saving ? "Saving..." : "Save & next"}
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}
