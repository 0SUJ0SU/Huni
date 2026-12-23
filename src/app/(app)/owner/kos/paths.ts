export const KOS_LIST_PATH = "/owner/kos";
export const ADD_KOS_PATH = "/owner/kos/new";
export const kosPath = (kosId: string) => `/owner/kos/${kosId}`;
export const ARCHIVED_KOS_ID = "archived";
export const ARCHIVED_KOS_PATH = `${KOS_LIST_PATH}#${ARCHIVED_KOS_ID}`;
