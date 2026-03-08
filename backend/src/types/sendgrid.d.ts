/**
 * Type declaration for @sendgrid/mail when the package is not yet installed.
 * Run `npm install @sendgrid/mail` in the backend to use SendGrid.
 */
declare module '@sendgrid/mail' {
  interface MailData {
    to: string | string[];
    from: string;
    subject: string;
    html?: string;
    text?: string;
  }

  interface ClientResponse {
    statusCode: number;
    body?: unknown;
  }

  function setApiKey(apiKey: string): void;
  function send(data: MailData): Promise<[ClientResponse, unknown]>;

  const mail: {
    setApiKey: typeof setApiKey;
    send: typeof send;
  };

  export default mail;
}
