export const ROUTES = {
  login: "/login",
  register: "/register",
  tickets: "/tickets",
  ticketNew: "/tickets/new",
  ticket: (id: string) => `/tickets/${id}`,
  analytics: "/analytics",
  queue: "/support/queue",
  myTickets: "/support/my-tickets",
  supportTicket: (id: string) => `/support/tickets/${encodeURIComponent(id)}`,
  adminUsers: "/admin/users",
  adminCategories: "/admin/categories",
} as const;
