import type { Metadata } from "next";
import { ContactEmail, Fill, LegalPage, type LegalSection } from "@/components/legal/legal-page";
import { legalDetails, pwaName } from "@/lib/site";

// Plain text that never changes between visits: built once and served from the cache.
export const dynamic = "force-static";
export const metadata: Metadata = { title: `Terms of service · ${pwaName}` };

const sections: LegalSection[] = [
  { id: "agreement", title: "These terms", body: <p>
    These terms apply to everyone who signs in to {pwaName}. By signing in you agree to
    them. If you use {pwaName} for an institution, the institution is also bound by any separate agreement it has with us;
    where that agreement differs, it applies.
  </p> },
  { id: "accounts", title: "Accounts", body: <ul>
    <li>Accounts are created by an administrator or manager. Each account is for one person only.</li>
    <li>Keep your password and sign-in codes private. Do not trust a shared or public device.</li>
    <li>Tell your administrator, or write to <ContactEmail />, straight away if you think someone else has used your account.</li>
    <li>Administrators and managers may change your access, or deactivate your account, at any time.</li>
  </ul> },
  { id: "use", title: "Acceptable use", body: <>
    <p>Use {pwaName} only for your institution&rsquo;s legitimate work. You must not:</p>
    <ul>
      <li>record customer data without a lawful reason, or contact people who asked not to be contacted;</li>
      <li>copy, export or share customer data outside your work, or for anyone else&rsquo;s purposes;</li>
      <li>try to see data for centers or institutions you do not work for;</li>
      <li>probe, overload or try to get around the app&rsquo;s security (report weaknesses instead, see the
        <a href="/security"> Security</a> page);</li>
      <li>upload anything unlawful, harmful or that you have no right to use (for example a logo you do not own).</li>
    </ul>
  </> },
  { id: "data", title: "Your institution's data", body: <>
    <p>Customer, enquiry and sales records belong to the institution that entered them. We process them only to provide
      {" "}{pwaName}, as described in the <a href="/privacy">Privacy policy</a>.</p>
    <p>The institution is responsible for the accuracy of what its staff enter, for having customers&rsquo; consent
      where it is needed, and for how it uses Meta advertising features it switches on.</p>
  </> },
  { id: "meta", title: "Meta (Facebook) features", body: <p>
    Connecting a Meta ad account is optional. When it is connected, your institution also follows Meta&rsquo;s own terms,
    including its rules for Conversions API and customer lists. We are not responsible for Meta&rsquo;s services, prices
    or advertising results.
  </p> },
  { id: "service", title: "The service", body: <ul>
    <li>We work to keep {pwaName} available and secure, but it is provided &ldquo;as is&rdquo;, without a promise that
      it will always be available or free of errors.</li>
    <li>We may update, change or remove features. Updates appear in the app when they are ready.</li>
    <li>We may pause access to protect the service or other users, for example during a security problem.</li>
  </ul> },
  { id: "liability", title: "Limits of liability", body: <p>
    As far as the law allows, we are not liable for indirect or consequential losses, lost profits or lost business
    arising from use of {pwaName}. Nothing in these terms limits liability that cannot be limited by law.
  </p> },
  { id: "ending", title: "Ending use", body: <p>
    An institution can stop using {pwaName} at any time and ask for its data to be exported or deleted. We may end an
    account that breaks these terms. Sections on data, liability and law continue after use ends.
  </p> },
  { id: "law", title: "Law and disputes", body: <p>
    These terms are governed by the laws of India. Disputes will be heard by the courts of{" "}
    <Fill value={legalDetails.courts} label="City, State" />.
  </p> },
  { id: "changes", title: "Changes to these terms", body: <p>
    When these terms change, the date at the top changes. Important changes will be shown in the app before they apply.
    Questions: <ContactEmail />.
  </p> },
];

export default function TermsPage() {
  return <LegalPage title="Terms of service" sections={sections}
    intro={<p>The rules for using {pwaName}, in plain words.</p>} />;
}
