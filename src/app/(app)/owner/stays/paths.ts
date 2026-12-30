export const WAITING_PATH = "/owner/rooms/waiting";
export const moveRequestPath = (requestId: string) => `/owner/moves/${requestId}`;
export const noticePath = (noticeId: string) => `/owner/notices/${noticeId}`;
export const moveTenantPath = (roomId: string, occupancyId: string) => `/owner/rooms/${roomId}/move?who=${encodeURIComponent(occupancyId)}`;
export const checkOutPath = (roomId: string) => `/owner/rooms/${roomId}/check-out`;
export const lastDayPath = (roomId: string, occupancyId: string) => `/owner/rooms/${roomId}/last-day?who=${encodeURIComponent(occupancyId)}`;
