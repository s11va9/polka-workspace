// Reads the local mail trap of the check stack (Mailpit API), e.g. invitations and sign-in codes.
type Message = { ID: string; Subject: string; To: { Address: string }[] };
const api = () => process.env.MAIL_API_URL ?? "http://mail:8025";
export async function waitForMail(to: string, subject?: RegExp, timeout = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const response = await fetch(api() + "/api/v1/search?query=" + encodeURIComponent("to:" + to));
    const { messages } = (await response.json()) as { messages: Message[] };
    const found = messages.find((m) => !subject || subject.test(m.Subject));
    if (found) {
      const body = (await (await fetch(api() + "/api/v1/message/" + found.ID)).json()) as {
        Text: string;
        HTML: string;
      };
      return { subject: found.Subject, text: body.Text, html: body.HTML };
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error("No mail for " + to + " within " + timeout + " ms");
}
