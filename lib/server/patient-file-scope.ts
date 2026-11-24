export type PatientFileCategory = "laboratory" | "documents";

export function isPatientFileStorageKey(
  key: unknown,
  patientId: string,
  category: PatientFileCategory,
): key is string {
  if (typeof key !== "string" || !patientId) return false;
  const prefix = `patients/${patientId}/${category}/`;
  if (!key.startsWith(prefix)) return false;

  const objectName = key.slice(prefix.length);
  return objectName.length > 0
    && !objectName.includes("/")
    && !objectName.includes("\\")
    && !objectName.includes("..");
}
