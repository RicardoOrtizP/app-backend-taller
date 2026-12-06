import { createTransport, type Transporter } from "nodemailer";

const NODE_ENV = process.env.NODE_ENV as string;
const FRONTEND_URL = process.env.FRONTEND_URL as string;

let transporter: Transporter | null | undefined;

// getTransporter = obtenerTransporte: crea el transporte SMTP de Gmail
// una sola vez; null si no hay credenciales configuradas.
function getTransporter(): Transporter | null {
  if (transporter !== undefined) return transporter;
  if (!process.env.EMAIL_USER || !process.env.EMAIL_APP_PASSWORD) {
    transporter = null;
    return null;
  }
  transporter = createTransport({
    host: "smtp.gmail.com",
    port: 465,
    secure: true, // puerto 465 = SSL directo (587 sería STARTTLS con secure: false)
    auth: {
      user: process.env.EMAIL_USER,
      pass: process.env.EMAIL_APP_PASSWORD,
    },
  });
  return transporter;
}

// export async function sendPasswordResetEmail(
//   to: string,
//   resetUrl: string,
// ): Promise<void> {
//   if (NODE_ENV === "production") {
//     // TODO: conectar proveedor real. No loguear el enlace en producción.
//     console.warn(`[email] TODO proveedor real: enviar enlace de reset a ${to}`);
//     return;
//   }
//   console.log(`[email] Recuperación para ${to}: ${resetUrl}`);
// }

// export function buildResetUrl(token: string): string {
//   return `${FRONTEND_URL}/reset-password?token=${token}`;
// }

// export async function sendVerificationEmail(
//   to: string,
//   verificationUrl: string,
// ): Promise<void> {
//   if (process.env.NODE_ENV === "production") {
//     // TODO: conectar proveedor real. No loguear el enlace en producción.
//     console.warn(
//       `[email] TODO proveedor real: enviar enlace de verificación a ${to}`,
//     );
//     return;
//   }
//   console.log(`[email] Verificación para ${to}: ${verificationUrl}`);
// }

// export function buildVerificationUrl(token: string): string {
//   return `${process.env.FRONTEND_URL}/verify-email?token=${token}`;
// }

// sendMail = enviarCorreo: manda el correo si hay transporte; si no,
// en desarrollo imprime el enlace en el log y en producción avisa.
async function sendMail(
  to: string,
  subject: string,
  html: string,
  text: string,
  logLabel: string,
  url: string,
): Promise<void> {
  const transport = getTransporter();
  if (!transport) {
    if (process.env.NODE_ENV === "production") {
      console.warn(
        `[email] Sin SMTP configurado: no se envió ${logLabel} a ${to}`,
      );
      return;
    }
    console.log(`[email] ${logLabel} para ${to}: ${url}`);
    return;
  }
  let res = await transport.sendMail({
    from: `"${process.env.EMAIL_FROM_NAME}" <${process.env.EMAIL_USER}>`,
    to,
    subject,
    text,
    html,
  });
  console.log("red", res);
}

// buildMailHtml = armarHtml: cuerpo del correo con botón + enlace en texto
// (por si el cliente de correo no muestra el botón).
function buildMailHtml(body: string, buttonLabel: string, url: string): string {
  return [
    `<p>Hola,</p>`,
    `<p>${body}</p>`,
    `<p><a href="${url}" style="display: inline-block; padding: 12px 24px; background-color: #FF2E7E; color: #ffffff; text-decoration: none; border-radius: 8px;">${buttonLabel}</a></p>`,
    `<p>Si el botón no funciona, copia y pega este enlace en tu navegador:</p>`,
    `<p>${url}</p>`,
    `<p>— ${process.env.EMAIL_FROM_NAME}</p>`,
  ].join("\n");
}

export async function sendPasswordResetEmail(
  to: string,
  resetUrl: string,
): Promise<void> {
  const body =
    "Recibimos una solicitud para restablecer tu contraseña. Abre el enlace para crear una nueva (vence en 1 hora):";
  await sendMail(
    to,
    `Restablece tu contraseña — ${process.env.EMAIL_FROM_NAME}`,
    buildMailHtml(body, "Restablecer mi contraseña", resetUrl),
    `${body}\n${resetUrl}`,
    "Recuperación",
    resetUrl,
  );
}

export function buildResetUrl(token: string): string {
  return `${process.env.FRONTEND_URL}/reset-password?token=${token}`;
}

export async function sendVerificationEmail(
  to: string,
  verificationUrl: string,
): Promise<void> {
  const body =
    "Gracias por registrarte. Abre el enlace para verificar tu correo y poder iniciar sesión (vence en 24 horas):";
  await sendMail(
    to,
    `Verifica tu correo — ${process.env.EMAIL_FROM_NAME}`,
    buildMailHtml(body, "Verificar mi correo", verificationUrl),
    `${body}\n${verificationUrl}`,
    "Verificación",
    verificationUrl,
  );
}

export function buildVerificationUrl(token: string): string {
  return `${process.env.FRONTEND_URL}/verify-email?token=${token}`;
}
