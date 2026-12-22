import { useEffect, useRef, useState } from "react";
import { Camera, ImagePlus } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { SelectField, TextField } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { WebcamCaptureModal } from "@/components/ui/WebcamCaptureModal";
import { extractErrorMessage } from "@/lib/apiClient";
import { CHAIN_LABELS } from "@/lib/branding";
import { useStoreOptions } from "@/features/stores/api";
import { uploadEmployeePhoto, useSaveEmployee, useStoreManagers } from "@/features/employees/api";
import { designationLabels, type Designation, type Employee } from "@/types/employees";

interface Props {
  open: boolean;
  onClose: () => void;
  /** null = add a new employee. */
  employee: Employee | null;
  defaultStoreId?: string;
}

const today = () => new Date().toISOString().slice(0, 10);

interface FormState {
  name: string;
  mobile: string;
  dateOfJoining: string;
  designation: Designation;
  department: string;
  storeId: string;
  managerId: string;
}

export function EmployeeFormModal({ open, onClose, employee, defaultStoreId }: Props) {
  const toast = useToast();
  const { data: stores = [] } = useStoreOptions();
  const save = useSaveEmployee();
  const fileRef = useRef<HTMLInputElement>(null);
  const [webcam, setWebcam] = useState(false);
  const [photo, setPhoto] = useState<{ file: File; preview: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState<FormState>({
    name: "",
    mobile: "",
    dateOfJoining: today(),
    designation: "SALESPERSON",
    department: "",
    storeId: "",
    managerId: "",
  });

  useEffect(() => {
    if (!open) return;
    setPhoto(null);
    setForm(
      employee
        ? {
            name: employee.name,
            mobile: employee.mobile ?? "",
            dateOfJoining: employee.dateOfJoining,
            designation: employee.designation,
            department: employee.department ?? "",
            storeId: employee.store.id,
            managerId: employee.manager?.id ?? "",
          }
        : { name: "", mobile: "", dateOfJoining: today(), designation: "SALESPERSON", department: "", storeId: defaultStoreId ?? stores[0]?.id ?? "", managerId: "" }
    );
  }, [open, employee, defaultStoreId, stores]);

  const isSalesman = form.designation === "SALESPERSON";
  const { data: managers = [] } = useStoreManagers(isSalesman ? form.storeId : undefined);
  const hasLogin = Boolean(employee?.userId);
  const valid = form.name.trim().length >= 2 && !!form.storeId && !!form.dateOfJoining && (!isSalesman || !!form.managerId);

  function applyPhoto(file: File) {
    if (photo) URL.revokeObjectURL(photo.preview);
    setPhoto({ file, preview: URL.createObjectURL(file) });
  }

  async function submit() {
    setBusy(true);
    try {
      let photoDocumentId: string | undefined;
      if (photo) photoDocumentId = (await uploadEmployeePhoto(photo.file, form.storeId)).id;
      const payload = {
        name: form.name.trim(),
        mobile: form.mobile.trim() || null,
        dateOfJoining: form.dateOfJoining,
        designation: form.designation,
        department: form.department.trim() || null,
        managerId: isSalesman ? form.managerId : null,
        ...(photoDocumentId ? { photoDocumentId } : {}),
        ...(employee ? {} : { storeId: form.storeId }),
      };
      await save.mutateAsync({ id: employee?.id, payload });
      toast.success(employee ? "Employee updated" : "Employee added");
      onClose();
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not save the employee"));
    } finally {
      setBusy(false);
    }
  }

  const photoSrc = photo?.preview ?? employee?.photoUrl ?? null;

  return (
    <Modal
      open={open}
      onClose={onClose}
      locked={busy}
      size="lg"
      title={employee ? `Edit ${employee.code}` : "Add employee"}
      description={employee ? undefined : "A permanent employee code (EMP-0001, EMP-0002, ...) is generated when you save."}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={!valid || busy}>
            {busy ? "Saving..." : "Save employee"}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-[150px_1fr]">
        <div>
          <div className="aspect-[3/4] w-full overflow-hidden rounded-xl border border-brand-100 bg-brand-50">
            {photoSrc ? (
              <img src={photoSrc} alt="Employee" className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full flex-col items-center justify-center gap-1 text-xs text-ink-400">
                <Camera className="h-7 w-7" />
                Photo
              </div>
            )}
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) applyPhoto(f);
              e.target.value = "";
            }}
          />
          <div className="mt-2 grid grid-cols-2 gap-1.5">
            <Button size="sm" onClick={() => setWebcam(true)}>
              <Camera className="h-3.5 w-3.5" />
            </Button>
            <Button size="sm" variant="secondary" onClick={() => fileRef.current?.click()}>
              <ImagePlus className="h-3.5 w-3.5" />
            </Button>
          </div>
          <WebcamCaptureModal open={webcam} onClose={() => setWebcam(false)} onCapture={applyPhoto} />
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label="Full name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <TextField label="Mobile" value={form.mobile} inputMode="tel" onChange={(e) => setForm({ ...form, mobile: e.target.value })} />
          <TextField
            label="Date of joining"
            type="date"
            required
            value={form.dateOfJoining}
            onChange={(e) => setForm({ ...form, dateOfJoining: e.target.value })}
          />
          <SelectField
            label="Designation"
            required
            value={form.designation}
            disabled={hasLogin}
            hint={hasLogin ? "Has an app login - change the role on the Users page." : isSalesman ? "Salesmen have no app access; they are only named on bills." : undefined}
            onChange={(e) => setForm({ ...form, designation: e.target.value as Designation, managerId: "" })}
          >
            {(Object.keys(designationLabels) as Designation[]).map((d) => (
              <option key={d} value={d}>
                {designationLabels[d]}
              </option>
            ))}
          </SelectField>
          <TextField label="Department" value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value })} />
          <SelectField
            label="Store / branch"
            required
            value={form.storeId}
            disabled={Boolean(employee)}
            hint={employee ? "Use Transfer on the profile page to move an employee." : undefined}
            onChange={(e) => setForm({ ...form, storeId: e.target.value, managerId: "" })}
          >
            {stores.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.code}) · {CHAIN_LABELS[s.chain]}
              </option>
            ))}
          </SelectField>
          {isSalesman && (
            <SelectField
              label="Reports to (manager)"
              required
              placeholder={managers.length ? "Select a manager" : "No manager in this store"}
              value={form.managerId}
              onChange={(e) => setForm({ ...form, managerId: e.target.value })}
            >
              {managers.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} ({m.code})
                </option>
              ))}
            </SelectField>
          )}
        </div>
      </div>
    </Modal>
  );
}
