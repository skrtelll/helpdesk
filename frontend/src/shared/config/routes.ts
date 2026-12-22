export const ROUTES = {
  login: "/login",
  register: "/register",
  tickets: "/tickets",
  ticketNew: "/tickets/new",
  ticket: (id: string) => `/tickets/${id}`,
  queue: "/support/queue",
  adminUsers: "/admin/users",
  adminCategories: "/admin/categories",
} as const;
