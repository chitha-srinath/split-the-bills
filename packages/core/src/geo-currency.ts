import { DEFAULT_PROFILE_CURRENCY } from "./constants.js";
import type { SupportedCurrencyCode } from "./types.js";

// Canada and the US share the "America/" prefix, so both need listing city by city.
const ZONES: Partial<Record<SupportedCurrencyCode, RegExp>> = {
  USD: /^(US\/.+|Pacific\/Honolulu|America\/(New_York|Detroit|Chicago|Menominee|Denver|Boise|Phoenix|Los_Angeles|Anchorage|Juneau|Sitka|Metlakatla|Yakutat|Nome|Adak|Puerto_Rico|Indianapolis|Fort_Wayne|Louisville|(Indiana|Kentucky|North_Dakota)\/.+))$/,
  CAD: /^(Canada\/.+|America\/(St_Johns|Halifax|Glace_Bay|Moncton|Goose_Bay|Blanc-Sablon|Toronto|Montreal|Nipigon|Thunder_Bay|Iqaluit|Pangnirtung|Atikokan|Coral_Harbour|Winnipeg|Rainy_River|Resolute|Rankin_Inlet|Regina|Swift_Current|Edmonton|Cambridge_Bay|Yellowknife|Inuvik|Creston|Dawson|Dawson_Creek|Fort_Nelson|Whitehorse|Vancouver))$/,
  GBP: /^(GB|Europe\/(London|Belfast|Jersey|Guernsey|Isle_of_Man))$/,
  EUR: /^(Atlantic\/(Canary|Madeira|Azores)|Africa\/Ceuta|Asia\/Nicosia|Europe\/(Amsterdam|Andorra|Athens|Berlin|Bratislava|Brussels|Dublin|Helsinki|Lisbon|Ljubljana|Luxembourg|Madrid|Malta|Mariehamn|Monaco|Nicosia|Paris|Podgorica|Riga|Rome|San_Marino|Sofia|Tallinn|Vatican|Vienna|Vilnius|Zagreb))$/,
  JPY: /^(Asia\/Tokyo|Japan)$/,
  KRW: /^(Asia\/Seoul|ROK)$/,
  AUD: /^(Australia\/.+|Antarctica\/Macquarie)$/,
};

/**
 * The currency of the country the device is in; rupees in India and anywhere we can't match.
 * shortcut: reads the device time zone (no permission prompt or IP lookup), so a wrong clock setting
 * gives the wrong country; switch to an IP lookup if that matters.
 */
export function geoCurrency(
  timeZone: string = Intl.DateTimeFormat().resolvedOptions().timeZone,
): SupportedCurrencyCode {
  const match = Object.entries(ZONES).find(([, zones]) => zones.test(timeZone));
  return (match?.[0] as SupportedCurrencyCode | undefined) ?? DEFAULT_PROFILE_CURRENCY;
}
