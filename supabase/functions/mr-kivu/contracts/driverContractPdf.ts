// @ts-nocheck: a copy of src/lib/driverContractPdf.ts, checked there. Do not edit: run node scripts/build-mr-kivu-contracts.mjs
// The driver agreement, filled in from what Fleet records when a driver
// starts working: two A4 pages, Kivu Ride's letterhead, in Kinyarwanda,
// English or French. The company side carries the MD's signature and the
// stamp; the driver signs in the empty box. contractDoc() is a plain
// function (no app imports) so it can be rendered outside the browser too.

export type ContractLang = 'rw' | 'en' | 'fr';
export const CONTRACT_LANGS: { key: ContractLang; label: string }[] = [
  { key: 'rw', label: 'Kinyarwanda' }, { key: 'en', label: 'English' }, { key: 'fr', label: 'Français' },
];

export interface ContractData {
  lang: ContractLang;
  number: string;              // e.g. KR-DRV-2026-0042
  issuedOn: string;            // YYYY-MM-DD
  company: { legal_name: string; tin: string; address: string; phone: string; email: string; website: string };
  driver: {
    full_name: string; national_id: string; licence_number: string; licence_category: string;
    phone: string; phone_alt?: string | null;
    district: string; sector: string; cell: string; village: string; address_detail?: string | null;
    village_chief_name?: string | null; village_chief_phone?: string | null;
    emergency_name: string; emergency_phone: string; emergency_relation: string;
  };
  car: { plate: string; model: string | null } | null;
  startDate: string;           // YYYY-MM-DD
  rate: number;                // RWF per payment period
  rhythm: 'daily' | 'weekly';
  outsideKigali: boolean;
  collateral: number;          // 0 when none
  firstPayment: number;        // 0 when none
  firstPaymentDays?: number | null;  // days the first payment covers
  firstPaymentFrom?: string | null;  // YYYY-MM-DD
  firstPaymentTo?: string | null;    // YYYY-MM-DD
  defaultDays: number;         // unpaid days in a row after which the car can be taken back
  noticeDays: number;
  sample?: boolean;            // blanks instead of amounts and dates, no signature
  draft?: boolean;             // marked DRAFT across the page (Mr. Kivu's drafts)
}

export interface ContractImages { logo: string | null; signature: string | null; stamp: string | null }

const NAVY = '#17263A';
const GREEN = '#4F7B3E';
const MUTED = '#5B6B7F';
const LINE = '#D5DCE4';
const TINT = '#F3F6F2';

const num = (n: number) => Math.round(n).toLocaleString('en-US');

// ---- amounts in words ------------------------------------------------------
export function enWords(n: number): string {
  n = Math.round(n);
  if (n === 0) return 'zero';
  const a = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
  const t = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
  const h = (x: number): string => x < 20 ? a[x] : x < 100 ? t[Math.floor(x / 10)] + (x % 10 ? '-' + a[x % 10] : '') : a[Math.floor(x / 100)] + ' hundred' + (x % 100 ? ' and ' + h(x % 100) : '');
  const parts: string[] = [];
  for (const [v, w] of [[1e9, 'billion'], [1e6, 'million'], [1e3, 'thousand']] as const) {
    if (n >= v) { parts.push(h(Math.floor(n / v)) + ' ' + w); n %= v; }
  }
  if (n) parts.push(h(n));
  return parts.join(' ');
}
function frWords(n: number): string {
  n = Math.round(n);
  if (n === 0) return 'zéro';
  const u = ['', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix', 'onze', 'douze', 'treize', 'quatorze', 'quinze', 'seize', 'dix-sept', 'dix-huit', 'dix-neuf'];
  const t = ['', '', 'vingt', 'trente', 'quarante', 'cinquante', 'soixante'];
  const two = (x: number): string => {
    if (x < 20) return u[x];
    if (x < 70) { const d = Math.floor(x / 10), r = x % 10; return t[d] + (r === 1 ? '-et-un' : r ? '-' + u[r] : ''); }
    if (x < 80) return 'soixante' + (x === 71 ? '-et-onze' : '-' + u[x - 60]);
    return 'quatre-vingt' + (x === 80 ? 's' : '-' + u[x - 80]);
  };
  const three = (x: number): string => {
    const c = Math.floor(x / 100), r = x % 100;
    const cs = c === 0 ? '' : c === 1 ? 'cent' : u[c] + ' cent' + (r === 0 ? 's' : '');
    return [cs, r ? two(r) : ''].filter(Boolean).join(' ');
  };
  const parts: string[] = [];
  const m = Math.floor(n / 1e6); if (m) { parts.push(three(m) + (m > 1 ? ' millions' : ' million')); n %= 1e6; }
  const k = Math.floor(n / 1e3); if (k) { parts.push(k === 1 ? 'mille' : three(k).replace(/cents$/, 'cent') + ' mille'); n %= 1e3; }
  if (n) parts.push(three(n));
  return parts.join(' ');
}

// ---- dates -----------------------------------------------------------------
const MONTHS: Record<ContractLang, string[]> = {
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
  fr: ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'],
  rw: ['Mutarama', 'Gashyantare', 'Werurwe', 'Mata', 'Gicurasi', 'Kamena', 'Nyakanga', 'Kanama', 'Nzeri', 'Ukwakira', 'Ugushyingo', 'Ukuboza'],
};
const dateIn = (lang: ContractLang, d: string) => {
  const [y, m, day] = d.split('-').map(Number);
  return lang === 'rw' ? `ku wa ${day} ${MONTHS.rw[m - 1]} ${y}` : `${day} ${MONTHS[lang][m - 1]} ${y}`;
};

type Run = string | { text: string; bold?: boolean };
type Para = Run[];

/** Every word of the agreement, per language. */
function texts(d: ContractData) {
  const L = d.lang;
  const D = (x: string) => (d.sample || !x ? '____ / ____ / ________' : dateIn(L, x));
  const amt = (n: number) => d.sample ? `__________ ${L === 'en' ? 'RWF' : 'FRW'}` : L === 'en' ? `${num(n)} RWF (${enWords(n)} Rwandan francs)` : L === 'fr' ? `${num(n)} FRW (${frWords(n)} francs rwandais)` : `amafaranga y'u Rwanda ${num(n)} (${num(n)} FRW)`;
  const daily = d.rhythm === 'daily';
  const firstSpan = d.firstPaymentDays && d.firstPaymentFrom && d.firstPaymentTo;
  const B = (text: string) => ({ text, bold: true });
  const addr = L === 'rw'
    ? [d.driver.village && `Umudugudu wa ${d.driver.village}`, d.driver.cell && `Akagari ka ${d.driver.cell}`, d.driver.sector && `Umurenge wa ${d.driver.sector}`, d.driver.district && `Akarere ka ${d.driver.district}`]
    : L === 'fr'
      ? [d.driver.village && `village ${d.driver.village}`, d.driver.cell && `cellule ${d.driver.cell}`, d.driver.sector && `secteur ${d.driver.sector}`, d.driver.district && `district ${d.driver.district}`]
      : [d.driver.village && `${d.driver.village} village`, d.driver.cell && `${d.driver.cell} cell`, d.driver.sector && `${d.driver.sector} sector`, d.driver.district && `${d.driver.district} district`];

  if (L === 'rw') return {
    title: "AMASEZERANO Y'UMUSHOFERI", no: 'No.', page: (p: number) => `Urupapuro ${p} kuri 2`, initials: "Intangiriro z'izina ry'umushoferi:",
    intro: `Aya masezerano akozwe i Kigali ${D(d.issuedOn)}, hagati ya:`,
    companyH: 'IKIGO', driverH: 'UMUSHOFERI',
    companyP: `TIN ${d.company.tin}, ${d.company.address}. Gihagarariwe n'Umuyobozi Mukuru. Hano hasi cyitwa "Kivu Ride".`,
    driverP: `Indangamuntu No. ${d.driver.national_id}. Uruhushya rwo gutwara No. ${d.driver.licence_number} (icyiciro ${d.driver.licence_category}). Hano hasi yitwa "Umushoferi".`,
    f: { phone: 'Telefoni', lives: 'Aho atuye', exact: 'Aho atuye neza', chief: "Umukuru w'umudugudu", contact: 'Uwo guhamagara niba atabonetse', contactPhone: 'Telefoni ye', car: 'Imodoka', start: 'Itariki yo gutangira', pay: 'Amafaranga yishyura' },
    carNone: 'Izamuhabwa mu nyandiko', perDay: 'ku munsi', perWeek: 'mu cyumweru', addr,
    clauses: [
      ['Imodoka', [
        [`Kivu Ride iha Umushoferi uburenganzira bwo gukoresha imodoka yavuzwe haruguru, hamwe n'ibyangombwa byayo, urufunguzo n'ikarita yo gusharija, atwara abagenzi ba Kivu Ride guhera ku itariki yo gutangira. Imodoka ikomeza kuba umutungo wa Kivu Ride cyangwa nyirayo. Uko imodoka imeze byandikwa ku rupapuro rwo kuyakira, rusinywa n'impande zombi kandi rukaba igice cy'aya masezerano.`],
        [`Umushoferi wenyine ni we wemerewe gutwara imodoka. Ntashobora kuyitiza, kuyikodesha cyangwa kuyiha undi muntu, kuyikoresha mu kazi kadafitanye isano na Kivu Ride, cyangwa mu bikorwa bitemewe n'amategeko.`],
      ]],
      ['Kwishyura Kivu Ride', [
        [`Umushoferi yishyura Kivu Ride `, B(amt(d.rate)), ` ${daily ? 'buri munsi, bitarenze saa tatu z\'ijoro (21:00) z\'uwo munsi' : 'buri cyumweru mbere, bitarenze ku Cyumweru gitangira icyo cyumweru (icyumweru gitangira ku Cyumweru kikarangira ku wa Gatandatu)'}, akoresheje MoMo cyangwa banki kuri konti zemewe za Kivu Ride gusa. Amafaranga ahawe umuntu mu ntoki ntabarwa nk'ubwishyu. Ubwishyu bwose bwandikwa mu bitabo bya Kivu Ride, Umushoferi ashobora gusaba kubireba igihe cyose.`],
        [`Ubwishyu bubanza kwishyura umwenda wa kera, keretse Kivu Ride yanditse ukundi. Iminsi imodoka imara mu igaraje rya Kivu Ride kubera ikibazo kitatewe n'Umushoferi ntibarwa. Ikiruhuko kigomba kumvikanwaho na Fleet mbere; ikiruhuko kitumvikanyweho kirishyurwa.`],
        ...(d.firstPayment > 0 ? [[`Mu gusinya, Umushoferi yishyuye `, B(amt(d.firstPayment)), `. Ni ubwishyu, si ingwate, kandi bwishyura ${firstSpan ? `iminsi ${d.firstPaymentDays}, kuva ${D(d.firstPaymentFrom!)} kugeza ${D(d.firstPaymentTo!)}` : 'iminsi ya mbere y\'akazi ku giciro cyavuzwe haruguru'}.`] as Para] : []),
      ]],
      ['Ingwate', [
        d.collateral > 0
          ? [`Umushoferi yahaye Kivu Ride ingwate ya `, B(amt(d.collateral)), `. Ibikwa ukwayo kandi ntiyishyura umunsi n'umwe. Amasezerano narangira imodoka igasubizwa, Kivu Ride iyisubiza mu minsi 14, ikuyemo amafaranga yose Umushoferi agifitiye (ubwishyu, amande, ibyangiritse cyangwa ibibura).`]
          : [`Nta ngwate yatanzwe. Amafaranga Umushoferi azaba agifitiye Kivu Ride amasezerano narangira agomba kwishyurwa yose.`],
      ]],
      ["Iminsi itishyuwe no kwamburwa imodoka", [
        [`Umushoferi namara `, B(`iminsi ${d.defaultDays} ikurikirana atishyura`), `, cyangwa ntakurikize gahunda yo kwishyura yumvikanyeho na Kivu Ride, Kivu Ride ishobora kumwambura imodoka ako kanya aho iri hose, nta yindi nteguza. Umushoferi atanga imodoka, urufunguzo, ibyangombwa n'ikarita yo gusharija igihe abisabwe. Kwamburwa imodoka ntibikuraho umwenda; ugomba kwishyurwa kandi Kivu Ride ishobora kuwishyuza, harimo no mu nkiko.`],
      ]],
      ['Aho imodoka ishobora kujya', [
        d.outsideKigali
          ? [B('Umushoferi yemerewe kujyana imodoka hanze ya Kigali'), ` ku kazi, amaze kumenyesha Fleet aho agiye n'igihe azamarayo mbere yo kugenda. Akomeza kubazwa imodoka, ubwishyu n'amande yose muri urwo rugendo.`]
          : [B("Imodoka igomba guguma mu Mujyi wa Kigali."), ` Kujya hanze ya Kigali bisaba uruhushya rwanditse rwa Kivu Ride mbere. Urugendo rwo hanze ya Kigali rutabiherewe uruhushya ni ikosa rikomeye nk'uko biteganywa mu ngingo ya 9.`],
        [`Igikoresho kigaragaza aho imodoka iri (tracker) kigomba guhora gikora. Kukizimya, kugipfuka cyangwa kucyangiza ni ikosa rikomeye.`],
      ]],
      ["Amande n'amakosa yo mu muhanda", [
        [`Umushoferi yishyura amande yose yo mu muhanda, ayo guparika n'ibindi bihano byatanzwe imodoka iri mu maboko ye, ku munsi ayaherewe, kandi bitarenze umunsi ukurikiyeho, akereka Fleet icyemezo cy'ubwishyu. Iyo atishyuye muri icyo gihe, Kivu Ride ishobora gufata imodoka kugeza yishyuye. Amande Kivu Ride yishyuye mu cyimbo cye yongerwa ku mwenda we. Amande atishyuwe ashobora gukurwa mu ngwate.`],
      ]],
      ["Kwita ku modoka", [
        [`Umushoferi agira imodoka isukuye imbere n'inyuma, isharijwe kandi imeze neza; agenzura amapine, amatara n'ibimenyetso by'ibibazo buri munsi; azana imodoka mu igaraje rya Kivu Ride ku isuzuma ryose riteganyijwe n'igihe cyose habonetse ikibazo; kandi ntayikoreshereza ahandi atabiherewe uruhushya na Fleet.`],
        [`Umushoferi amenyesha Fleet impanuka, ubujura, ibyangiritse cyangwa guhagarikwa na Polisi mu isaha imwe. Ibyangiritse bitewe n'uburangare bwe, imikoreshereze mibi cyangwa kutubahiriza aya masezerano, hamwe n'amafaranga y'ubwishingizi asabwa icyo gihe, byishyurwa n'Umushoferi.`],
      ]],
      ['Imyitwarire ya kinyamwuga', [
        [`Umushoferi yubaha kandi ni inyangamugayo ku bagenzi, abaturage n'abakozi ba Kivu Ride; akurikiza amabwiriza ya porogaramu ya Kivu Ride n'amategeko y'umuhanda; ntatwara yanyoye inzoga cyangwa ibiyobyabwenge; ntanywera itabi mu modoka; yambara neza; kandi yitaba telefoni za Kivu Ride mu masaha y'akazi. Amakuru y'abagenzi n'ay'ubucuruzi bwa Kivu Ride agirwa ibanga.`],
      ]],
      ['Kurangiza amasezerano', [
        [`Aya masezerano atangira ${D(d.startDate)} kandi akomeza kugeza igihe uruhande rumwe ruyahagaritse rubimenyesheje urundi mu nyandiko iminsi ${d.noticeDays} mbere. Kivu Ride ishobora kuyahagarika ako kanya kubera ikosa rikomeye: iminsi itishyuwe nk'uko biri mu ngingo ya 4, ingendo zitemewe, undi muntu utwaye imodoka, kwangiza tracker, gutwara yasinze, uburiganya, cyangwa imyitwarire mibi isubirwamo.`],
        [`Amasezerano narangira, Umushoferi asubiza imodoka, urufunguzo, ibyangombwa n'ikarita yo gusharija uwo munsi, imeze nk'uko yayakiriye uretse gusaza bisanzwe, kandi akishyura ibyo agisigaje byose.`],
      ]],
      ['Ibindi', [
        [`Umushoferi akora nk'umukozi wigenga (rwiyemezamirimo) kandi ni we ubazwa imisoro n'ubwiteganyirize bwe. Impinduka kuri aya masezerano zemerwa gusa iyo zanditswe zigasinywa n'impande zombi. Aya masezerano agengwa n'amategeko y'u Rwanda; impande zombi zibanza gukemura amakimbirane mu bwumvikane, bitashoboka akajyanwa mu nkiko zibifitiye ububasha i Kigali. Akozwe mu kopi ebyiri, buri ruhande rufata imwe. Mu gusinya, Umushoferi yemeza ko yasomye kandi yumvise buri ngingo.`],
      ]],
    ] as [string, Para[]][],
    sign: { driver: 'Umushoferi', id: 'Indangamuntu', company: 'Mu izina rya Kivu Ride', role: 'Umuyobozi Mukuru', signature: 'Umukono', date: 'Itariki:' },
  };

  if (L === 'fr') return {
    title: 'CONTRAT DE CHAUFFEUR', no: 'N°', page: (p: number) => `Page ${p} sur 2`, initials: 'Initiales du chauffeur :',
    intro: `Le présent contrat est conclu à Kigali le ${D(d.issuedOn)}, entre :`,
    companyH: 'LA SOCIÉTÉ', driverH: 'LE CHAUFFEUR',
    companyP: `NIF ${d.company.tin}, ${d.company.address}. Représentée par son Directeur Général. Ci-après « Kivu Ride ».`,
    driverP: `Carte d'identité n° ${d.driver.national_id}. Permis de conduire n° ${d.driver.licence_number} (catégorie ${d.driver.licence_category}). Ci-après « le Chauffeur ».`,
    f: { phone: 'Téléphone', lives: 'Domicile', exact: 'Adresse précise', chief: 'Chef de village', contact: 'Personne à contacter', contactPhone: 'Son téléphone', car: 'Véhicule', start: 'Date de début', pay: 'Versement' },
    carNone: 'Attribué par écrit', perDay: 'par jour', perWeek: 'par semaine', addr,
    clauses: [
      ['Le véhicule', [
        [`Kivu Ride confie au Chauffeur l'usage du véhicule indiqué ci-dessus, avec ses documents, sa clé et sa carte de recharge, pour transporter des passagers pour Kivu Ride à partir de la date de début. Le véhicule reste à tout moment la propriété de Kivu Ride ou de son propriétaire. Son état est consigné sur la fiche de remise, signée par les deux parties, qui fait partie du présent contrat.`],
        [`Seul le Chauffeur peut conduire le véhicule. Il ne peut ni le prêter, ni le louer, ni le confier à un tiers, ni l'utiliser pour du transport privé en dehors de Kivu Ride ou à des fins illégales.`],
      ]],
      ['Versements à Kivu Ride', [
        [`Le Chauffeur verse à Kivu Ride `, B(amt(d.rate)), ` ${daily ? 'par jour, chaque jour, au plus tard à 21h00 pour ce jour' : "par semaine, à l'avance, au plus tard le dimanche qui ouvre chaque semaine (du dimanche au samedi)"}, par MoMo ou virement bancaire sur les comptes officiels de Kivu Ride uniquement. De l'argent remis en main propre n'est pas un versement. Chaque versement est enregistré dans les registres de Kivu Ride, que le Chauffeur peut consulter à tout moment.`],
        [`Un versement règle d'abord la dette la plus ancienne, sauf mention contraire de Kivu Ride. Les jours où le véhicule est à l'atelier de Kivu Ride pour une panne non imputable au Chauffeur ne sont pas dus. Les jours de repos sont convenus à l'avance avec Fleet ; un jour de repos non convenu est dû.`],
        ...(d.firstPayment > 0 ? [[`À la signature, le Chauffeur a versé `, B(amt(d.firstPayment)), `. Il s'agit d'un versement et non d'une caution, qui couvre ${firstSpan ? `${d.firstPaymentDays} jours, du ${D(d.firstPaymentFrom!)} au ${D(d.firstPaymentTo!)}` : 'les premiers jours de travail au tarif ci-dessus'}.`] as Para] : []),
      ]],
      ['Caution', [
        d.collateral > 0
          ? [`Le Chauffeur a remis à Kivu Ride une caution de `, B(amt(d.collateral)), `. Elle est mise de côté et ne paie aucun jour. À la fin du contrat et après restitution du véhicule, Kivu Ride la rembourse sous 14 jours, déduction faite de toute somme encore due (versements, amendes, dommages ou objets manquants).`]
          : [`Aucune caution n'a été versée. Les sommes dues par le Chauffeur à la fin du contrat restent dues en totalité.`],
      ]],
      ['Jours impayés et reprise du véhicule', [
        [`Si le Chauffeur laisse `, B(`${d.defaultDays} jours consécutifs impayés`), `, ou ne respecte pas un plan de paiement convenu avec Kivu Ride, Kivu Ride peut reprendre le véhicule immédiatement, où qu'il se trouve, sans autre préavis. Le Chauffeur remet le véhicule, la clé, les documents et la carte de recharge sur demande. La reprise du véhicule n'annule pas la dette ; elle reste due et Kivu Ride peut la recouvrer, y compris en justice.`],
      ]],
      ['Zone de circulation', [
        d.outsideKigali
          ? [B('Le Chauffeur peut sortir de Kigali avec le véhicule'), ` pour le travail, après avoir informé Fleet de la destination et de la durée avant le départ. Il reste responsable du véhicule, des versements et de toute amende pendant le trajet.`]
          : [B('Le véhicule doit rester dans la Ville de Kigali.'), ` Toute sortie de Kigali nécessite l'autorisation écrite préalable de Kivu Ride. Un trajet hors de Kigali sans autorisation est une faute grave au sens de l'article 9.`],
        [`Le traceur GPS du véhicule doit rester allumé et connecté. L'éteindre, le couvrir ou le manipuler est une faute grave.`],
      ]],
      ['Amendes et infractions', [
        [`Le Chauffeur paie toute amende de circulation, de stationnement ou pénalité encourue pendant que le véhicule est sous sa garde, le jour même où il la reçoit et au plus tard le lendemain, et en présente la preuve à Fleet. À défaut, Kivu Ride peut reprendre le véhicule jusqu'au paiement. Une amende payée par Kivu Ride pour le Chauffeur s'ajoute à sa dette. Les amendes impayées peuvent être retenues sur la caution.`],
      ]],
      ['Entretien du véhicule', [
        [`Le Chauffeur garde le véhicule propre à l'intérieur et à l'extérieur, chargé et en bon état ; vérifie chaque jour les pneus, les feux et les voyants ; amène le véhicule à l'atelier de Kivu Ride pour chaque entretien prévu et dès qu'une panne apparaît ; et ne le fait jamais réparer ailleurs sans l'accord de Fleet.`],
        [`Le Chauffeur signale à Fleet tout accident, vol, dommage ou contrôle de police dans l'heure. Les dommages dus à sa négligence, à un mauvais usage ou au non-respect du contrat, ainsi que la franchise d'assurance dans ce cas, sont à sa charge.`],
      ]],
      ['Comportement professionnel', [
        [`Le Chauffeur est courtois et honnête envers les passagers, le public et le personnel de Kivu Ride ; respecte les règles de l'application Kivu Ride et le Code de la route ; ne conduit jamais sous l'effet de l'alcool ou de drogues ; ne fume pas dans le véhicule ; a une tenue correcte ; et répond aux appels de Kivu Ride pendant les heures de travail. Les informations sur les passagers et les affaires de Kivu Ride restent confidentielles.`],
      ]],
      ['Fin du contrat', [
        [`Le présent contrat prend effet le ${D(d.startDate)} et se poursuit jusqu'à ce que l'une des parties y mette fin par écrit avec un préavis de ${d.noticeDays} jours. Kivu Ride peut y mettre fin immédiatement en cas de faute grave : jours impayés comme à l'article 4, trajets non autorisés, autre personne au volant, manipulation du traceur, conduite en état d'ivresse, fraude ou mauvaise conduite répétée.`],
        [`À la fin du contrat, le Chauffeur restitue le jour même le véhicule, la clé, les documents et la carte de recharge, dans l'état constaté à la remise hors usure normale, et paie tout ce qui reste dû.`],
      ]],
      ['Dispositions générales', [
        [`Le Chauffeur travaille en tant que prestataire indépendant et est responsable de ses propres impôts et cotisations sociales. Toute modification du contrat n'est valable que par écrit et signée par les deux parties. Le contrat est régi par le droit rwandais ; les parties cherchent d'abord un règlement à l'amiable, puis saisissent les juridictions compétentes de Kigali. Il est établi en deux exemplaires, un pour chaque partie. En signant, le Chauffeur confirme avoir lu et compris chaque article.`],
      ]],
    ] as [string, Para[]][],
    sign: { driver: 'Le Chauffeur', id: "Carte d'identité", company: 'Pour Kivu Ride', role: 'Directeur Général', signature: 'Signature', date: 'Date :' },
  };

  return {
    title: 'DRIVER AGREEMENT', no: 'No.', page: (p: number) => `Page ${p} of 2`, initials: 'Driver initials:',
    intro: `This agreement is made in Kigali on ${D(d.issuedOn)}, between:`,
    companyH: 'THE COMPANY', driverH: 'THE DRIVER',
    companyP: `TIN ${d.company.tin}, ${d.company.address}. Represented by its Managing Director. Called "Kivu Ride" below.`,
    driverP: `National ID ${d.driver.national_id}. Driving licence ${d.driver.licence_number} (category ${d.driver.licence_category}). Called "the Driver" below.`,
    f: { phone: 'Phone', lives: 'Lives at', exact: 'Exact location', chief: 'Village chief', contact: 'If the Driver cannot be reached', contactPhone: 'Their phone', car: 'Vehicle', start: 'Start date', pay: 'Payment' },
    carNone: 'To be assigned in writing', perDay: 'per day', perWeek: 'per week', addr,
    clauses: [
      ['The vehicle', [
        [`Kivu Ride gives the Driver the use of the vehicle above, with its documents, key and charging card, to carry passengers for Kivu Ride from the start date. The vehicle stays the property of Kivu Ride or its owner at all times. Its condition is recorded on the handover checklist, which both parties sign and which forms part of this agreement.`],
        [`Only the Driver may drive the vehicle. The Driver may not lend, rent out or hand it to anyone else, use it for private hire outside Kivu Ride, or use it for any illegal purpose.`],
      ]],
      ['Payment to Kivu Ride', [
        [`The Driver pays Kivu Ride `, B(amt(d.rate)), ` ${daily ? 'per day, every day, no later than 21:00 for that day' : 'per week, in advance, no later than the Sunday that starts each week (weeks run Sunday to Saturday)'}, by MoMo or bank transfer to Kivu Ride's official accounts only. Cash handed to a person is not a payment. Every payment is recorded in Kivu Ride's records, which the Driver can ask to see at any time.`],
        [`A payment covers the oldest amount owed first, unless Kivu Ride records otherwise. Days the vehicle is in Kivu Ride's workshop for a fault that is not the Driver's are not charged. Days off must be agreed with Fleet in advance; a day off that was not agreed is charged.`],
        ...(d.firstPayment > 0 ? [[`On signing, the Driver paid `, B(amt(d.firstPayment)), `. It is a payment, not a deposit, and covers ${firstSpan ? `${d.firstPaymentDays} days, from ${D(d.firstPaymentFrom!)} to ${D(d.firstPaymentTo!)}` : 'the first days of work at the rate above'}.`] as Para] : []),
      ]],
      ['Collateral', [
        d.collateral > 0
          ? [`The Driver has given Kivu Ride a collateral of `, B(amt(d.collateral)), `. It is set aside and does not pay any day. When this agreement ends and the vehicle is returned, Kivu Ride gives it back within 14 days, less any amount the Driver still owes (payments, fines, damage or missing items).`]
          : [`No collateral was given. Amounts the Driver owes at the end of this agreement remain due in full.`],
      ]],
      ['Unpaid days and taking back the vehicle', [
        [`If the Driver leaves `, B(`${d.defaultDays} days in a row unpaid`), `, or does not keep a payment plan agreed with Kivu Ride, Kivu Ride may take the vehicle back at once, wherever it is, without further notice. The Driver hands over the vehicle, key, documents and charging card when asked. Taking the vehicle back does not cancel what the Driver owes; it remains due and Kivu Ride may recover it, including through the courts.`],
      ]],
      ['Where the vehicle may go', [
        d.outsideKigali
          ? [B('The Driver may take the vehicle outside Kigali'), ` for work, after telling Fleet where and for how long before leaving. The Driver remains responsible for the vehicle, payments and any fine during the trip.`]
          : [B('The vehicle must stay inside the City of Kigali.'), ` Leaving Kigali needs written permission from Kivu Ride beforehand. A trip outside Kigali without it is a serious breach under clause 9.`],
        [`The vehicle's tracker must stay on and connected. Switching it off, covering it or interfering with it is a serious breach.`],
      ]],
      ['Fines and traffic offences', [
        [`The Driver pays every traffic fine, parking fine or penalty incurred while the vehicle is in their care, on the day they receive it and in any case by the next day, and shows Fleet the proof. If it is not paid by then, Kivu Ride may take the vehicle back until it is paid. A fine Kivu Ride pays for the Driver is added to what the Driver owes. Unpaid fines may be taken from the collateral.`],
      ]],
      ['Taking care of the vehicle', [
        [`The Driver keeps the vehicle clean inside and out, charged, and in good order; checks tyres, lights and warning lights every day; brings the vehicle to Kivu Ride's workshop for every scheduled service and as soon as a fault appears; and never has it repaired elsewhere without Fleet's approval.`],
        [`The Driver reports any accident, theft, damage or police stop to Fleet within one hour. Damage caused by the Driver's negligence, misuse or breach of this agreement, and any insurance excess in that case, is paid by the Driver.`],
      ]],
      ['Professional conduct', [
        [`The Driver is polite and honest with passengers, the public and Kivu Ride's staff; follows the Kivu Ride app's rules and the Highway Code; never drives after alcohol or drugs; does not smoke in the vehicle; dresses neatly; and answers Kivu Ride's calls during working hours. Information about passengers and Kivu Ride's business stays confidential.`],
      ]],
      ['Ending the agreement', [
        [`This agreement starts on ${D(d.startDate)} and continues until either party ends it with ${d.noticeDays} days' notice in writing. Kivu Ride may end it at once for a serious breach: payments left unpaid as in clause 4, unauthorised trips, another person driving, tampering with the tracker, driving under the influence, fraud, or repeated misconduct.`],
        [`When the agreement ends, the Driver returns the vehicle, key, documents and charging card the same day, in the condition recorded at handover apart from normal wear, and pays everything still owed.`],
      ]],
      ['General', [
        [`The Driver works as an independent contractor and is responsible for their own taxes and social security. Changes to this agreement are valid only in writing, signed by both parties. This agreement is governed by the laws of Rwanda; the parties first try to settle any dispute amicably, then before the competent courts in Kigali. It is made in two copies, one for each party. By signing, the Driver confirms they have read and understood every clause.`],
      ]],
    ] as [string, Para[]][],
    sign: { driver: 'The Driver', id: 'National ID', company: 'On behalf of Kivu Ride', role: 'Managing Director', signature: 'Signature', date: 'Date:' },
  };
}

export function contractDoc(d: ContractData, img: ContractImages) {
  const c = d.company;
  const T = texts(d);

  const label = (t: string) => ({ text: t, fontSize: 7, color: MUTED, margin: [0, 0, 0, 1] });
  const val = (t: string) => ({ text: t || '-', fontSize: 9, bold: true, color: NAVY });
  const cell = (l: string, v: string) => ({ stack: [label(l), val(v)], margin: [0, 2, 0, 2] });
  const para = (p: Para) => ({ text: p.map((r) => (typeof r === 'string' ? r : r)), margin: [0, 0, 0, 2] });

  const BOX_H = 84;
  const box = () => ({ canvas: [{ type: 'rect', x: 0, y: 0, w: 235, h: BOX_H, r: 6, lineColor: LINE, lineWidth: 1 }] });

  const driverSign = {
    stack: [
      { text: T.sign.driver, bold: true, fontSize: 9, color: NAVY },
      { text: d.driver.full_name, fontSize: 8, color: MUTED, margin: [0, 2, 0, 0] },
      { text: `${T.sign.id} ${d.driver.national_id}`, fontSize: 8, color: MUTED, margin: [0, 2, 0, 0] },
      { ...box(), margin: [0, 6, 0, 2] },
      { text: T.sign.signature, fontSize: 7, color: MUTED },
      { text: T.sign.date, fontSize: 8, color: MUTED, margin: [0, 8, 0, 0] },
    ],
  };

  // The company side: signature over the box, the stamp overlapping its right
  // edge the way a hand stamp lands, and the issue date filled in.
  const companySign = {
    stack: [
      { text: T.sign.company, bold: true, fontSize: 9, color: NAVY },
      { text: T.sign.role, fontSize: 8, color: MUTED, margin: [0, 2, 0, 0] },
      { text: ' ', fontSize: 8, margin: [0, 2, 0, 0] },
      { ...box(), margin: [0, 6, 0, 2] },
      // drawn over the box only when there is a signature or stamp (a sample has none)
      ...((img.signature || img.stamp) ? [{
        // drawn over the box: the signature on the left, the stamp landing on its right
        margin: [0, -(BOX_H + 2), 0, 2], columnGap: 0, height: BOX_H,
        columns: [
          img.signature ? { image: img.signature, width: 138, margin: [14, 20, 0, 0] } : { text: '', width: 152 },
          img.stamp ? { image: img.stamp, width: 82, margin: [6, 1, 0, 0] } : { text: '' },
        ],
      }] : []),
      { text: `${T.sign.signature} · ${d.lang === 'rw' ? "kashe y'ikigo" : d.lang === 'fr' ? 'cachet' : 'stamp'}`, fontSize: 7, color: MUTED },
      { text: `${T.sign.date} ${d.sample ? '____ / ____ / ________' : dateIn(d.lang, d.issuedOn).replace(/^ku wa /, '')}`, fontSize: 8, color: MUTED, margin: [0, 8, 0, 0] },
    ],
  };

  return {
    pageSize: 'A4',
    pageMargins: [40, 92, 40, 44],
    info: { title: `${T.title} ${d.number} · ${d.driver.full_name}`, author: c.legal_name, subject: T.title },
    defaultStyle: { fontSize: 8.6, lineHeight: 1.18, color: '#1F2A37' },
    ...(d.sample ? { watermark: { text: d.lang === 'rw' ? 'URUGERO' : d.lang === 'fr' ? 'MODÈLE' : 'SAMPLE', color: GREEN, opacity: 0.06, bold: true } } : d.draft ? { watermark: { text: 'DRAFT', color: GREEN, opacity: 0.06, bold: true } } : {}),
    header: (page: number) => ({
      margin: [40, 24, 40, 0],
      stack: [
        {
          columns: [
            img.logo ? { image: img.logo, width: 46 } : { text: '', width: 46 },
            {
              stack: [
                { text: c.legal_name, bold: true, fontSize: 11, color: NAVY },
                { text: `TIN ${c.tin} · ${c.address}`, fontSize: 7.5, color: MUTED },
                { text: `${c.phone} · ${c.email} · ${c.website}`, fontSize: 7.5, color: MUTED },
              ], margin: [8, 4, 0, 0],
            },
            {
              stack: [
                { text: T.title, bold: true, fontSize: 12, color: GREEN, alignment: 'right' },
                { text: `${T.no} ${d.number}`, fontSize: 8, color: NAVY, alignment: 'right' },
                { text: T.page(page), fontSize: 7.5, color: MUTED, alignment: 'right' },
              ], width: 210, margin: [0, 4, 0, 0],
            },
          ],
        },
        { canvas: [{ type: 'line', x1: 0, y1: 6, x2: 515, y2: 6, lineWidth: 2, lineColor: GREEN }] },
      ],
    }),
    footer: () => ({
      margin: [40, 10, 40, 0],
      columns: [
        { text: `${c.legal_name} · ${T.title} ${d.number}`, fontSize: 7, color: MUTED },
        { text: `${T.initials} ______`, fontSize: 7, color: MUTED, alignment: 'right' },
      ],
    }),
    content: [
      { text: T.intro, margin: [0, 0, 0, 4] },
      {
        table: {
          widths: ['*', '*'],
          body: [[
            { stack: [{ text: T.companyH, bold: true, fontSize: 8, color: GREEN }, val(c.legal_name), { text: T.companyP, fontSize: 8 }], fillColor: TINT, margin: [6, 5, 6, 5] },
            { stack: [{ text: T.driverH, bold: true, fontSize: 8, color: GREEN }, val(d.driver.full_name), { text: T.driverP, fontSize: 8 }], fillColor: TINT, margin: [6, 5, 6, 5] },
          ]],
        },
        layout: { hLineWidth: () => 0, vLineWidth: (i: number) => (i === 1 ? 6 : 0), vLineColor: () => '#FFFFFF' },
      },
      {
        margin: [0, 6, 0, 0],
        table: {
          widths: ['*', '*', '*'],
          body: [
            [cell(T.f.phone, [d.driver.phone, d.driver.phone_alt].filter(Boolean).join(' / ')), cell(T.f.lives, T.addr.filter(Boolean).join(', ')), cell(T.f.exact, d.driver.address_detail ?? '')],
            [cell(T.f.chief, [d.driver.village_chief_name, d.driver.village_chief_phone].filter(Boolean).join(', ')), cell(T.f.contact, `${d.driver.emergency_name} (${d.driver.emergency_relation})`), cell(T.f.contactPhone, d.driver.emergency_phone)],
            [cell(T.f.car, d.car ? `${d.car.plate}${d.car.model ? ` · ${d.car.model}` : ''}` : T.carNone), cell(T.f.start, d.sample || !d.startDate ? '___ / ___ / _____' : dateIn(d.lang, d.startDate).replace(/^ku wa /, '')), cell(T.f.pay, `${d.sample ? '__________' : num(d.rate)} ${d.lang === 'en' ? 'RWF' : 'FRW'} ${d.rhythm === 'daily' ? T.perDay : T.perWeek}`)],
          ],
        },
        layout: { hLineWidth: (i: number, node: { table: { body: unknown[] } }) => (i === 0 || i === node.table.body.length ? 0 : 0.6), vLineWidth: () => 0, hLineColor: () => LINE, paddingLeft: () => 0 },
      },
      ...T.clauses.map(([title, paras], i) => ({
        stack: [
          { text: `${i + 1}. ${title}`, bold: true, fontSize: 9.5, color: GREEN, margin: [0, 6, 0, 2] },
          ...paras.map(para),
        ],
      })),
      { margin: [0, 14, 0, 0], unbreakable: true, columns: [driverSign, companySign], columnGap: 25 },
    ],
  };
}

/** Builds the PDF in the browser and downloads it. */
export async function downloadDriverContract(d: ContractData, signing: { signature: string | null; stamp: string | null }) {
  const { getPdfMake, getLogoDataUrl } = await import('./pdfmake.ts');
  const [pdfMake, logo] = await Promise.all([getPdfMake(), getLogoDataUrl()]);
  const safe = d.driver.full_name.replace(/[^\w]+/g, '-').replace(/^-|-$/g, '');
  pdfMake.createPdf(contractDoc(d, { logo, ...signing })).download(`Kivu-Ride-Driver-Agreement-${d.lang.toUpperCase()}-${safe}-${d.number}.pdf`);
}

/** Builds the PDF in the browser and returns it, to be stored and downloaded. */
export async function driverContractBlob(d: ContractData, signing: { signature: string | null; stamp: string | null }) {
  const { getPdfMake, getLogoDataUrl } = await import('./pdfmake.ts');
  const [pdfMake, logo] = await Promise.all([getPdfMake(), getLogoDataUrl()]);
  const safe = d.driver.full_name.replace(/[^\w]+/g, '-').replace(/^-|-$/g, '');
  const blob: Blob = await new Promise((res) => pdfMake.createPdf(contractDoc(d, { logo, ...signing })).getBlob(res));
  return { blob, name: `Kivu-Ride-Driver-Agreement-${d.lang.toUpperCase()}-${safe}-${d.number}.pdf` };
}
