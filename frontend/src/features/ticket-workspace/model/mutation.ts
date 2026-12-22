/** Операция выполняется последовательно; true означает, что сервер подтвердил изменение. */
export type RunTicketMutation = (request: () => Promise<unknown>, success: string) => Promise<boolean>;
