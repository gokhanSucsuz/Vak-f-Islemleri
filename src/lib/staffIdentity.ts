export const SUPERADMIN_DISPLAY_NAME = "Gökhan SUÇSUZ";
export const SUPERADMIN_DEFAULT_TITLE = "Sosyal Yardım ve İnceleme Görevlisi";

const SUPERADMIN_NAME_EXACT_REGEX = /^(s[üu]per\s*adm[iİı]n|superadmin)$/i;
const SUPERADMIN_NAME_GLOBAL_REGEX = /s[üu]per\s*adm[iİı]n/gi;
const GOKHAN_NAME_REGEX = /^g[öo]khan\s+su[çc]suz$/i;
const GENERIC_TITLE_REGEX = /^(s[üu]per\s*adm[iİı]n|superadmin|personel)$/i;

export function isSuperAdminIdentity(params?: {
  name?: string | null;
  role?: string | null;
  email?: string | null;
}): boolean {
  if (!params) return false;
  const role = String(params.role || "").trim().toLowerCase();
  if (role === "superadmin") return true;

  const email = String(params.email || "").trim().toLowerCase();
  if (email === "gokhansucsuz@gmail.com" || email === "gokhan") return true;

  const name = String(params.name || "").trim();
  if (SUPERADMIN_NAME_EXACT_REGEX.test(name) || GOKHAN_NAME_REGEX.test(name)) {
    return true;
  }

  return false;
}

/**
 * Personel / kullanıcı adını görüntülerken "Süper Admin" ifadesini her zaman
 * "Gökhan SUÇSUZ" olarak normalize eder.
 */
export function formatStaffDisplayName(
  name?: string | null,
  role?: string | null,
  email?: string | null,
  fallback = "Personel"
): string {
  const rawName = String(name || "").trim();

  if (
    String(role || "").trim().toLowerCase() === "superadmin" ||
    String(email || "").trim().toLowerCase() === "gokhansucsuz@gmail.com" ||
    SUPERADMIN_NAME_EXACT_REGEX.test(rawName)
  ) {
    return SUPERADMIN_DISPLAY_NAME;
  }

  if (!rawName) {
    return fallback;
  }

  if (SUPERADMIN_NAME_GLOBAL_REGEX.test(rawName)) {
    return rawName.replace(SUPERADMIN_NAME_GLOBAL_REGEX, SUPERADMIN_DISPLAY_NAME);
  }

  return rawName;
}

/**
 * Dilekçelerde ("Bilgi için" kısmı), sunularda ve kullanıcı kartlarında
 * unvan / görev bilgisini normalize eder. Süper Admin (Gökhan SUÇSUZ) veya
 * unvanı boş / "Personel" / "Süper Admin" olan kayıtlar için
 * "Sosyal Yardım ve İnceleme Görevlisi" döndürür.
 */
export function formatStaffDisplayTitle(
  title?: string | null,
  role?: string | null,
  name?: string | null,
  email?: string | null,
  fallback = SUPERADMIN_DEFAULT_TITLE
): string {
  const rawTitle = String(title || "").trim();
  const isSA = isSuperAdminIdentity({ name, role, email });

  if (isSA) {
    if (rawTitle && !GENERIC_TITLE_REGEX.test(rawTitle)) {
      return rawTitle.replace(SUPERADMIN_NAME_GLOBAL_REGEX, SUPERADMIN_DEFAULT_TITLE);
    }
    return SUPERADMIN_DEFAULT_TITLE;
  }

  if (!rawTitle || GENERIC_TITLE_REGEX.test(rawTitle)) {
    return fallback;
  }

  return rawTitle.replace(SUPERADMIN_NAME_GLOBAL_REGEX, SUPERADMIN_DEFAULT_TITLE);
}

/**
 * Metin veya HTML içeriklerinde geçen "Süper Admin" ibarelerini
 * "Gökhan SUÇSUZ" ile değiştirir.
 */
export function replaceSuperAdminLabel(text?: string | null): string {
  if (!text) return "";
  return String(text).replace(SUPERADMIN_NAME_GLOBAL_REGEX, SUPERADMIN_DISPLAY_NAME);
}
