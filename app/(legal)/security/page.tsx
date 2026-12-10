import type { Metadata } from "next";
import { ContactEmail, LegalPage, type LegalSection } from "@/components/legal/legal-page";
import { pwaName } from "@/lib/site";
import { loginCodeMinutes, passwordLockMinutes, passwordMaxFailures, sessionHours, trustedDeviceDays } from "@/lib/login";

// Plain text that never changes between visits: built once and served from the cache.
export const dynamic = "force-static";
export const metadata: Metadata = { title: `Security · ${pwaName}` };

const sections: LegalSection[] = [
  { id: "signin", title: "Signing in", body: <ul>
    <li>A password and, on any new device, a six-digit code sent by e-mail. Codes work for {loginCodeMinutes} minutes
      and only once.</li>
    <li>After {passwordMaxFailures} wrong passwords, that account waits {passwordLockMinutes} minutes. Too many attempts
      from one network are stopped too.</li>
    <li>Passwords are stored only as a one-way scrambled value. Nobody at {pwaName} can read them.</li>
    <li>Sessions end after {sessionHours} hours without use and whenever the password changes. A trusted device is
      remembered for {trustedDeviceDays} days at most.</li>
  </ul> },
  { id: "access", title: "Who can see what", body: <ul>
    <li>Sales staff and managers see only the centers they work for. Administrators see the institutions they run.</li>
    <li>These limits are checked on the server for every request, not just hidden on screen.</li>
    <li>Each institution&rsquo;s and center&rsquo;s records are kept in their own separate tables.</li>
    <li>Important actions, such as changing settings or Meta audiences, are recorded in an audit log.</li>
  </ul> },
  { id: "data", title: "Protecting data", body: <ul>
    <li>All traffic is encrypted (HTTPS only, enforced with HSTS).</li>
    <li>Data is stored in India (Mumbai) by Supabase and served by Vercel from Mumbai.</li>
    <li>Meta access keys are encrypted (AES-256-GCM), never sent to a browser and never written into links or logs.</li>
    <li>Phone numbers sent to Meta are scrambled (SHA-256) first.</li>
    <li>Secret keys stay on the server and are never part of the app&rsquo;s pages.</li>
  </ul> },
  { id: "browser", title: "In your browser", body: <ul>
    <li>Sign-in cookies are HttpOnly, Secure and SameSite=Strict, so page scripts and other sites cannot read or send them.</li>
    <li>A strict Content Security Policy lets the app load code only from itself, and no other site may put {pwaName} in a frame.</li>
    <li>No third-party analytics, advertising scripts or trackers run in the app. Fonts are served by the app itself.</li>
    <li>The camera, microphone, location and payment features of your device are switched off for the app.</li>
  </ul> },
  { id: "you", title: "What you can do", body: <ul>
    <li>Use a password you do not use anywhere else.</li>
    <li>Do not trust a shared or public device, and sign out when you finish on one.</li>
    <li>{pwaName} will never ask for your password or sign-in code by phone, WhatsApp or e-mail.</li>
    <li>If something looks wrong, tell your administrator.</li>
  </ul> },
  { id: "report", title: "Reporting a security problem", body: <>
    <p>If you find a weakness, please e-mail <ContactEmail /> with the steps to reproduce it. Please don&rsquo;t access
      other people&rsquo;s data, disrupt the service, or share the problem publicly before it is fixed.</p>
    <p>We will reply within 5 working days and tell you when it is fixed. Our contact details for researchers are also at
      {" "}<a href="/.well-known/security.txt">/.well-known/security.txt</a>.</p>
  </> },
  { id: "incidents", title: "If something goes wrong", body: <p>
    If a breach affects personal data, we will tell the affected institutions without delay and, where the law requires,
    the people affected and the Data Protection Board of India.
  </p> },
];

export default function SecurityPage() {
  return <LegalPage title="Security" sections={sections}
    intro={<p>How {pwaName} keeps your account and your institution&rsquo;s data safe, and how to report a problem.</p>} />;
}
