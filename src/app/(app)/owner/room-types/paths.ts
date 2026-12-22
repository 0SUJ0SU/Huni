export const ROOM_TYPES_PATH = "/owner/room-types";
export const newRoomTypePath = (kosId: string) => `/owner/room-types/new?kos=${encodeURIComponent(kosId)}`;
export const roomTypePath = (typeId: string) => `/owner/room-types/${typeId}`;
