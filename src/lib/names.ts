/** The first name staff are called by: the last word of "NIYIGENA Fabrice". */
export const shortName = (full: string) => full.trim().split(/\s+/).slice(-1)[0];
