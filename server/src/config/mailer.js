import nodemailer from 'nodemailer';
import env from './env.js';

/**
 * Nodemailer transport. In NODE_ENV=test a jsonTransport is used — messages are
 * serialised in memory and never hit the network.
 */
export function createTransport() {
  if (env.isTest) return nodemailer.createTransport({ jsonTransport: true });
  return nodemailer.createTransport({
    host: env.MAILTRAP_HOST,
    port: env.MAILTRAP_PORT,
    auth: { user: env.MAILTRAP_USER, pass: env.MAILTRAP_PASS },
  });
}

let transport = createTransport();

export const getTransport = () => transport;
/** Replace the transport (tests may inject a stub with a sendMail() method). */
export const setTransport = (t) => {
  transport = t;
};

export default getTransport;
