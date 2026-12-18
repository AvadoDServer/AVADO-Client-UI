import { adminUrl } from "../../config/pageAddress";

/** Links into the AVADO Admin (same box). */
export const ADMIN_URL = adminUrl();
export const ADMIN_STORE_URL = `${ADMIN_URL}/#/installer`;
export const adminPackageUrl = (packageName: string) => `${ADMIN_URL}/#/packages/${packageName}`;
/** The Admin resolves a package name to its store entry. */
export const adminInstallerUrl = (packageName: string) => `${ADMIN_URL}/#/installer/${packageName}`;
