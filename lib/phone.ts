/*
 * Phone numbers with a country code, for the browser and the server alike.
 *
 * Stored the way enquiries and customers always were (11 Dec 2026), so nothing saved before needs changing and Meta
 * matching (lib/meta-rules.ts, enquiries.enq_phone_hash) keeps working:
 *   India:      9876543210        (10 digits, no code)
 *   elsewhere:  +971501234567     (+, country code, number)
 * Each center has a country (org.centers.country), which every phone box there starts on.
 */

// ISO code | name | dialling code. Countries sharing +1 or +7 all keep that code.
const list = "AF|Afghanistan|93;AL|Albania|355;DZ|Algeria|213;AD|Andorra|376;AO|Angola|244;AG|Antigua and Barbuda|1;AR|Argentina|54;AM|Armenia|374;AU|Australia|61;AT|Austria|43;AZ|Azerbaijan|994;BS|Bahamas|1;BH|Bahrain|973;BD|Bangladesh|880;BB|Barbados|1;BY|Belarus|375;BE|Belgium|32;BZ|Belize|501;BJ|Benin|229;BT|Bhutan|975;BO|Bolivia|591;BA|Bosnia and Herzegovina|387;BW|Botswana|267;BR|Brazil|55;BN|Brunei|673;BG|Bulgaria|359;BF|Burkina Faso|226;BI|Burundi|257;KH|Cambodia|855;CM|Cameroon|237;CA|Canada|1;CV|Cape Verde|238;CF|Central African Republic|236;TD|Chad|235;CL|Chile|56;CN|China|86;CO|Colombia|57;KM|Comoros|269;CG|Congo|242;CD|Congo (DRC)|243;CR|Costa Rica|506;CI|Côte d'Ivoire|225;HR|Croatia|385;CU|Cuba|53;CY|Cyprus|357;CZ|Czechia|420;DK|Denmark|45;DJ|Djibouti|253;DM|Dominica|1;DO|Dominican Republic|1;EC|Ecuador|593;EG|Egypt|20;SV|El Salvador|503;GQ|Equatorial Guinea|240;ER|Eritrea|291;EE|Estonia|372;SZ|Eswatini|268;ET|Ethiopia|251;FJ|Fiji|679;FI|Finland|358;FR|France|33;GA|Gabon|241;GM|Gambia|220;GE|Georgia|995;DE|Germany|49;GH|Ghana|233;GR|Greece|30;GD|Grenada|1;GT|Guatemala|502;GN|Guinea|224;GW|Guinea-Bissau|245;GY|Guyana|592;HT|Haiti|509;HN|Honduras|504;HK|Hong Kong|852;HU|Hungary|36;IS|Iceland|354;IN|India|91;ID|Indonesia|62;IR|Iran|98;IQ|Iraq|964;IE|Ireland|353;IL|Israel|972;IT|Italy|39;JM|Jamaica|1;JP|Japan|81;JO|Jordan|962;KZ|Kazakhstan|7;KE|Kenya|254;KI|Kiribati|686;KW|Kuwait|965;KG|Kyrgyzstan|996;LA|Laos|856;LV|Latvia|371;LB|Lebanon|961;LS|Lesotho|266;LR|Liberia|231;LY|Libya|218;LI|Liechtenstein|423;LT|Lithuania|370;LU|Luxembourg|352;MO|Macao|853;MG|Madagascar|261;MW|Malawi|265;MY|Malaysia|60;MV|Maldives|960;ML|Mali|223;MT|Malta|356;MH|Marshall Islands|692;MR|Mauritania|222;MU|Mauritius|230;MX|Mexico|52;FM|Micronesia|691;MD|Moldova|373;MC|Monaco|377;MN|Mongolia|976;ME|Montenegro|382;MA|Morocco|212;MZ|Mozambique|258;MM|Myanmar|95;NA|Namibia|264;NR|Nauru|674;NP|Nepal|977;NL|Netherlands|31;NZ|New Zealand|64;NI|Nicaragua|505;NE|Niger|227;NG|Nigeria|234;KP|North Korea|850;MK|North Macedonia|389;NO|Norway|47;OM|Oman|968;PK|Pakistan|92;PW|Palau|680;PS|Palestine|970;PA|Panama|507;PG|Papua New Guinea|675;PY|Paraguay|595;PE|Peru|51;PH|Philippines|63;PL|Poland|48;PT|Portugal|351;QA|Qatar|974;RO|Romania|40;RU|Russia|7;RW|Rwanda|250;KN|Saint Kitts and Nevis|1;LC|Saint Lucia|1;VC|Saint Vincent and the Grenadines|1;WS|Samoa|685;SM|San Marino|378;ST|São Tomé and Príncipe|239;SA|Saudi Arabia|966;SN|Senegal|221;RS|Serbia|381;SC|Seychelles|248;SL|Sierra Leone|232;SG|Singapore|65;SK|Slovakia|421;SI|Slovenia|386;SB|Solomon Islands|677;SO|Somalia|252;ZA|South Africa|27;KR|South Korea|82;SS|South Sudan|211;ES|Spain|34;LK|Sri Lanka|94;SD|Sudan|249;SR|Suriname|597;SE|Sweden|46;CH|Switzerland|41;SY|Syria|963;TW|Taiwan|886;TJ|Tajikistan|992;TZ|Tanzania|255;TH|Thailand|66;TL|Timor-Leste|670;TG|Togo|228;TO|Tonga|676;TT|Trinidad and Tobago|1;TN|Tunisia|216;TR|Türkiye|90;TM|Turkmenistan|993;TV|Tuvalu|688;UG|Uganda|256;UA|Ukraine|380;AE|United Arab Emirates|971;GB|United Kingdom|44;US|United States|1;UY|Uruguay|598;UZ|Uzbekistan|998;VU|Vanuatu|678;VA|Vatican City|39;VE|Venezuela|58;VN|Vietnam|84;YE|Yemen|967;ZM|Zambia|260;ZW|Zimbabwe|263";

export type Country = { iso: string; name: string; dial: string };
export const countries: Country[] = list.split(";").map(row => { const [iso, name, dial] = row.split("|"); return { iso, name, dial }; });
const byIso = new Map(countries.map(c => [c.iso, c]));
export const countryIsos = countries.map(c => c.iso) as [string, ...string[]];
export const defaultCountry = "IN";
export const countryOf = (iso: string | null | undefined) => byIso.get(iso ?? "") ?? byIso.get(defaultCountry)!;
/** The flag, drawn by the device from the two letters (no picture to download). */
export const flag = (iso: string) => String.fromCodePoint(...[...iso.toUpperCase()].map(ch => 0x1f1a5 + ch.charCodeAt(0)));

/** How a stored phone looks in this app: India `9876543210` or international `+971501234567`. */
export const storedPhone = /^(\d{10}|\+[1-9]\d{6,14})$/;

/**
 * What was typed in a phone box, with the country chosen beside it, as stored. Null when it isn't a phone number.
 * Typing a full number starting with + (or 00) wins over the country chosen, so a pasted number keeps its own code.
 */
export function joinPhone(iso: string, typed: string): string | null {
  const text = typed.trim();
  if (!text) return null;
  if (/^(\+|00)/.test(text)) {
    const digits = text.replace(/^00/, "").replace(/\D/g, "");
    if (digits.length === 12 && digits.startsWith("91")) return digits.slice(2);
    return /^[1-9]\d{6,14}$/.test(digits) ? `+${digits}` : null;
  }
  let digits = text.replace(/\D/g, "");
  const country = countryOf(iso);
  // Its own code typed without the +, as when copied from a WhatsApp chat.
  if (country.iso === "IN" && digits.length === 12 && digits.startsWith("91")) digits = digits.slice(2);
  digits = digits.replace(/^0+/, ""); // the trunk 0 used inside a country (0484…, 07700…)
  if (country.iso === "IN") return /^\d{10}$/.test(digits) ? digits : null;
  const full = country.dial + digits;
  return digits.length >= 4 && /^[1-9]\d{6,14}$/.test(full) ? `+${full}` : null;
}

/** A stored phone split back into its country and the rest, to edit it. `prefer` breaks ties such as +1 (US or Canada). */
export function splitPhone(stored: string | null | undefined, prefer = defaultCountry): { iso: string; local: string } {
  const value = (stored ?? "").trim();
  if (!value) return { iso: prefer, local: "" };
  if (/^\d{10}$/.test(value)) return { iso: "IN", local: value };
  if (value.startsWith("+")) {
    const digits = value.slice(1).replace(/\D/g, "");
    const preferred = countryOf(prefer);
    if (digits.startsWith(preferred.dial)) return { iso: preferred.iso, local: digits.slice(preferred.dial.length) };
    for (const length of [3, 2, 1]) {
      const match = countries.find(c => c.dial === digits.slice(0, length));
      if (match) return { iso: match.iso, local: digits.slice(length) };
    }
  }
  return { iso: prefer, local: value }; // saved before codes were asked for: shown as typed
}

/** For reading: `98765 43210` in India, `+971 501234567` elsewhere. */
export function phoneText(stored: string) {
  if (/^\d{10}$/.test(stored)) return `${stored.slice(0, 5)} ${stored.slice(5)}`;
  if (/^\+\d+$/.test(stored)) { const { iso, local } = splitPhone(stored, "US"); return `+${countryOf(iso).dial} ${local}`; }
  return stored;
}
