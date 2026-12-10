import type { Metadata } from "next";
import { ContactEmail, ContactPhone, Fill, LegalPage, type LegalSection } from "@/components/legal/legal-page";
import { legalDetails, pwaName } from "@/lib/site";
import { sessionHours, trustedDeviceDays } from "@/lib/login";

// Plain text that never changes between visits: built once and served from the cache.
export const dynamic = "force-static";
export const metadata: Metadata = { title: `Privacy policy · ${pwaName}` };

const sections: LegalSection[] = [
  { id: "who", title: "Who we are", body: <>
    <p>{pwaName} (&ldquo;we&rdquo;, &ldquo;us&rdquo;) is a work tool for the staff of the
      institutions and centers that use it: administrators, managers and sales staff. Customers never sign in to it.</p>
    <p>For staff accounts, we decide how personal data is used. For customer and enquiry records, each institution decides
      what it records and why, and we process that data on its behalf and on its instructions.</p>
  </> },
  { id: "collect", title: "What we collect", body: <>
    <h3>About staff</h3>
    <ul>
      <li>Name, work e-mail address, phone number (if entered), role, and the institutions and centers you work for.</li>
      <li>Your password, stored only as a one-way scrambled value (we cannot read it).</li>
      <li>Sign-in records: six-digit e-mail codes (kept only until used or expired), a record of failed attempts (by a
        scrambled e-mail and network address), and the devices you chose to trust.</li>
      <li>What you do in the app that others need to see, such as calls logged, enquiries moved and settings changed
        (an audit record).</li>
    </ul>
    <h3>About customers and enquiries (entered by staff)</h3>
    <ul>
      <li>Name, phone number, what they asked about, the center they contacted, calls and their outcomes, notes, and
        purchases with their value.</li>
      <li>Whether they asked not to be called, or not to be included in advertising.</li>
    </ul>
    <p>We do not collect payment card details, government ID numbers, precise location, or any data from customers&rsquo;
      own devices.</p>
  </> },
  { id: "use", title: "How we use it", body: <ul>
    <li>To let staff sign in securely and keep their sessions safe.</li>
    <li>To run each center&rsquo;s call queue, enquiries, customer list and reports.</li>
    <li>When an institution connects its Meta (Facebook) ad account: to report purchases back to Meta and to keep
      customer audiences up to date (see section 5).</li>
    <li>To keep the service working, investigate problems and prevent misuse.</li>
  </ul> },
  { id: "basis", title: "Legal basis and consent", body: <>
    <p>We follow India&rsquo;s Digital Personal Data Protection Act, 2023. Staff data is used to provide the service
      the staff member&rsquo;s employer has asked for. Each institution is responsible for having a lawful basis
      (such as the customer&rsquo;s consent) for the customer data it records and for any use of it in advertising.</p>
  </> },
  { id: "meta", title: "Meta (Facebook) advertising", body: <>
    <p>Only when an institution connects its own Meta ad account:</p>
    <ul>
      <li><strong>Purchases</strong> are sent to Meta as a scrambled (SHA-256) phone number, a scrambled country, the
        time and the amount. No names, notes or unscrambled numbers are sent.</li>
      <li><strong>Customer audiences</strong> are lists of scrambled phone numbers only.</li>
      <li>People who asked not to be called, or not to be used in advertising, are never sent, and are removed from
        audiences at the next update.</li>
    </ul>
    <p>Meta matches scrambled numbers to its own accounts under its own terms and privacy policy.</p>
  </> },
  { id: "share", title: "Who we share it with", body: <>
    <p>We do not sell personal data. We use these service providers, only to run {pwaName}:</p>
    <table>
      <thead><tr><th>Provider</th><th>What for</th><th>Where</th></tr></thead>
      <tbody>
        <tr><td>Supabase</td><td>Database</td><td>Mumbai, India</td></tr>
        <tr><td>Vercel</td><td>Hosting the app</td><td>Mumbai, India</td></tr>
        <tr><td>Resend</td><td>Sending sign-in code e-mails (your e-mail address and the code)</td><td>May be processed outside India</td></tr>
        <tr><td>Meta</td><td>Only if your institution connects it (section 5)</td><td>Meta&rsquo;s servers</td></tr>
      </tbody>
    </table>
    <p>Within an institution, staff see only the centers they work for; administrators see the institutions they run.
      We may also disclose data where the law requires it.</p>
  </> },
  { id: "cookies", title: "Cookies", body: <>
    <p>{pwaName} uses two cookies, both needed to sign in. Neither tracks you, and there are no analytics or advertising
      cookies.</p>
    <ul>
      <li><strong>Session cookie:</strong> keeps you signed in. It ends after {sessionHours} hours without use, or when
        you sign out.</li>
      <li><strong>Trusted-device cookie:</strong> lets this device skip the e-mail code for {trustedDeviceDays} days.</li>
    </ul>
    <p>Both can only be read by {pwaName}&rsquo;s server, not by scripts in the page or by other sites.</p>
  </> },
  { id: "keep", title: "How long we keep it", body: <ul>
    <li>Sign-in codes: until used, or a few minutes. Failed sign-in records: one day. Trusted devices: {trustedDeviceDays} days.</li>
    <li>Deleted centers can be restored for 30 days, then they are removed for good.</li>
    <li>Staff accounts and customer records: for as long as the institution uses {pwaName}, or until it asks us to
      delete them.</li>
  </ul> },
  { id: "rights", title: "Your rights", body: <>
    <p>You can ask to see the personal data held about you, to correct it, to have it deleted, or to withdraw a consent
      you gave. Customers should usually ask the institution or center they dealt with first. You can also write to us
      at <ContactEmail /> or call <ContactPhone />.</p>
    <p>We answer within 30 days. You may also complain to the Data Protection Board of India.</p>
  </> },
  { id: "grievance", title: "Grievance officer", body: <p>
    <Fill value={legalDetails.grievanceOfficer} label="Grievance officer name" />. E-mail: <ContactEmail />. Phone: <ContactPhone />.
  </p> },
  { id: "security", title: "Security", body: <p>
    How we protect data is described on the <a href="/security">Security</a> page. If we learn of a breach that affects
    your data, we will tell the affected institutions and, where the law requires, you and the Data Protection Board.
  </p> },
  { id: "changes", title: "Changes to this policy", body: <p>
    When this policy changes, the date at the top changes. Important changes will be shown in the app before they apply.
  </p> },
];

export default function PrivacyPage() {
  return <LegalPage title="Privacy policy" sections={sections}
    intro={<p>This policy explains what personal data {pwaName} holds, why, who it is shared with and the choices you have.</p>} />;
}
