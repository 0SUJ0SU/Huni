export const ROOMS_PATH = "/owner/rooms";
export const roomPath = (roomId: string) => `/owner/rooms/${roomId}`;
export const editRoomPath = (roomId: string) => `/owner/rooms/${roomId}/edit`;
export const addRoomsPath = (kosId: string) => `/owner/rooms/new?kos=${encodeURIComponent(kosId)}`;
