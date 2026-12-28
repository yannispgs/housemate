/**
 * A minimal SMTP client, for Brevo's relay (`smtp-relay.brevo.com:587`,
 * STARTTLS). Minimal on purpose: one send, in plain text, to one recipient.
 *
 * Why SMTP and not Brevo's API: the account filters IPs on the API (only the
 * VM is allowed), not on the SMTP relay. A Worker's IP changes.
 *
 * The dialogue is written against `SmtpConnection`, knowing nothing of the
 * network: the tests replay it with a fake connection, and `smtp-socket.ts`
 * plugs it into Cloudflare's TCP sockets.
 */

export interface SmtpReply {
  readonly code: number;
  readonly lines: readonly string[];
}

export interface SmtpConnection {
  /** Sends a command line; the CRLF line ending is added. */
  send(line: string): Promise<void>;
  /** Reads a complete reply, multi-line ones included. */
  reply(): Promise<SmtpReply>;
  /** Switches the connection to TLS, after the STARTTLS command. */
  startTls(): Promise<void>;
  close(): Promise<void>;
}

export interface SmtpCredentials {
  readonly login: string;
  readonly key: string;
}

export interface Envelope {
  /** A bare address, for `MAIL FROM`. */
  readonly from: string;
  readonly to: string;
}

/**
 * Reads the replies from a stream of lines. A multi-line reply repeats its
 * code followed by a hyphen (`250-…`), and ends with the code and a space.
 */
export class ReplyReader {
  private buffer = "";
  private readonly pending: string[] = [];

  /** Adds a chunk received; returns the replies it completes. */
  push(chunk: string): SmtpReply[] {
    this.buffer += chunk;
    const replies: SmtpReply[] = [];
    let end = this.buffer.indexOf("\r\n");

    while (end !== -1) {
      const line = this.buffer.slice(0, end);
      this.buffer = this.buffer.slice(end + 2);
      this.pending.push(line);

      if (line.charAt(3) !== "-") {
        replies.push({
          code: Number(line.slice(0, 3)),
          lines: this.pending.splice(0).map(entry => entry.slice(4)),
        });
      }

      end = this.buffer.indexOf("\r\n");
    }

    return replies;
  }
}

export class SmtpError extends Error {
  constructor(
    readonly step: string,
    readonly reply: SmtpReply,
  ) {
    super(`SMTP ${step} : ${reply.code} ${reply.lines.join(" ")}`);
    this.name = "SmtpError";
  }
}

async function expect(
  connection: SmtpConnection,
  step: string,
  accepted: number,
): Promise<void> {
  const reply = await connection.reply();

  if (reply.code !== accepted) {
    throw new SmtpError(step, reply);
  }
}

async function command(
  connection: SmtpConnection,
  line: string,
  step: string,
  accepted: number,
): Promise<void> {
  await connection.send(line);
  await expect(connection, step, accepted);
}

/** Base64 of a UTF-8 string (`btoa` only knows Latin-1). */
export function base64Utf8(text: string): string {
  let binary = "";

  for (const byte of new TextEncoder().encode(text)) {
    binary += String.fromCodePoint(byte);
  }

  return btoa(binary);
}

function ignore(): void {
  // The courtesies that end a dialogue: their failure changes nothing.
}

/**
 * The complete dialogue of one send. `data` is the message already formed
 * (`buildMessage`); its base64 body has no line starting with a dot, so there
 * is no dot-stuffing to do.
 */
export async function deliver(
  connection: SmtpConnection,
  credentials: SmtpCredentials,
  envelope: Envelope,
  data: string,
): Promise<void> {
  try {
    await expect(connection, "accueil", 220);
    await command(connection, "EHLO house-mate.app", "EHLO", 250);
    await command(connection, "STARTTLS", "STARTTLS", 220);
    await connection.startTls();
    // All that was announced before TLS is forgotten: introduce ourselves again.
    await command(connection, "EHLO house-mate.app", "EHLO chiffré", 250);
    const plain = base64Utf8(
      ["", credentials.login, credentials.key].join("\0"),
    );
    await command(connection, `AUTH PLAIN ${plain}`, "authentification", 235);
    await command(
      connection,
      `MAIL FROM:<${envelope.from}>`,
      "expéditeur",
      250,
    );
    await command(connection, `RCPT TO:<${envelope.to}>`, "destinataire", 250);
    await command(connection, "DATA", "DATA", 354);
    // A silence here leaves the acceptance unknown. It counts as a failure:
    // the caller may send again, and a duplicate is better than a lost alert.
    await command(connection, `${data}\r\n.`, "message", 250);
    // The relay has accepted the message: nothing after this may fail the send.
    await connection.send("QUIT").catch(ignore);
  } finally {
    // Nor may closing hide the error of a refused one.
    await connection.close().catch(ignore);
  }
}

export interface Message {
  /** `Name <address>`. */
  readonly from: string;
  readonly to: string;
  readonly subject: string;
  readonly text: string;
  readonly date: Date;
  readonly messageId: string;
}

/** A non-ASCII header, encoded as in RFC 2047. */
function encodedWord(text: string): string {
  // The sender's name and the subject have accents: encode all that is not
  // printable ASCII.
  return /^[\x20-\x7e]*$/.test(text) ? text : `=?UTF-8?B?${base64Utf8(text)}?=`;
}

/** `Name <address>`: only the name is encoded, the address stays as is. */
function encodedAddress(address: string): string {
  const open = address.lastIndexOf("<");

  if (open === -1 || !address.endsWith(">")) {
    return address;
  }

  const name = address.slice(0, open).trim();

  return `${encodedWord(name)} ${address.slice(open)}`;
}

/** The complete message, headers and body, lines ending in CRLF. */
export function buildMessage(message: Message): string {
  const body = base64Utf8(message.text.replace(/\r?\n/g, "\r\n"));
  const lines = body.match(/.{1,76}/g) ?? [];

  return [
    `From: ${encodedAddress(message.from)}`,
    `To: ${message.to}`,
    `Subject: ${encodedWord(message.subject)}`,
    `Date: ${message.date.toUTCString()}`,
    `Message-ID: <${message.messageId}>`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=utf-8",
    "Content-Transfer-Encoding: base64",
    "",
    ...lines,
  ].join("\r\n");
}
