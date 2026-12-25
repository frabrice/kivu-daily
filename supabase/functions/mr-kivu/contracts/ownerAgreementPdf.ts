// @ts-nocheck: a copy of src/lib/ownerAgreementPdf.ts, checked there. Do not edit: run node scripts/build-mr-kivu-contracts.mjs
// The owner's management agreement, filled in from what Finance records
// about the owner, their cars and the terms: Kivu Ride's letterhead, in
// Kinyarwanda, English or French. Two ways of managing a car - guaranteed
// (the owner is paid every week whatever the driver does) or shared risk
// (paid for the days the driver paid). One year, then the parties review
// and decide whether to renew. The company side carries the MD's signature
// and the stamp; the owner signs in the empty box.
//
// A sample (sample: true) prints blanks where the details go, with no
// signature - to show or send someone what the agreement looks like.
// ownerAgreementDoc() is a plain function (no app imports) so it can be
// rendered outside the browser too.

import { enWords, type ContractLang } from './driverContractPdf.ts';

export type OwnerModel = 'guaranteed' | 'shared';
export type WeekDay = 'monday' | 'tuesday' | 'wednesday' | 'thursday' | 'friday' | 'saturday' | 'sunday';

export interface OwnerAgreementCar {
  vehicle_id?: string | null;
  plate: string; make: string | null; model: string | null; year: number | null; colour: string | null; chassis: string | null;
  daily: number | null;          // RWF a day paid to the owner for this car
}

export interface OwnerAgreementData {
  lang: ContractLang;
  number: string;                // e.g. KR-OWN-2026-0001
  issuedOn: string | null;       // YYYY-MM-DD
  company: { legal_name: string; tin: string; address: string; phone: string; email: string; website: string };
  owner: {
    type: 'person' | 'company';
    full_name: string; national_id: string | null; tin: string | null;
    representative_name: string | null; representative_title: string | null;
    phone: string; email: string | null; address: string;
  };
  bank: { bank_name: string; account_number: string; account_name: string };
  cars: OwnerAgreementCar[];
  model: OwnerModel;
  paidDays: number;              // days a week the owner is paid for (6)
  payDay: WeekDay | null;
  monthlyFee: number | null;     // per car per month
  onboardingFee: number | null;  // per car, once
  startDate: string | null;      // YYYY-MM-DD
  endDate: string | null;        // YYYY-MM-DD, a year after the start
  sample?: boolean;              // blanks instead of details, no signature
  draft?: boolean;               // a preview before it is made: marked DRAFT, no signature
}

export interface OwnerAgreementImages { logo: string | null; signature: string | null; stamp: string | null }

const NAVY = '#17263A';
const GREEN = '#4F7B3E';
const MUTED = '#5B6B7F';
const LINE = '#D5DCE4';
const TINT = '#F3F6F2';

const num = (n: number) => Math.round(n).toLocaleString('en-US');
const BLANK = '____________________';
const SHORT = '__________';

/** The day before the same date a year later: a one-year term. */
export function oneYearFrom(start: string) {
  const [y, m, d] = start.split('-').map(Number);
  const x = new Date(Date.UTC(y + 1, m - 1, d));
  x.setUTCDate(x.getUTCDate() - 1);
  return x.toISOString().slice(0, 10);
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

const MONTHS: Record<ContractLang, string[]> = {
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
  fr: ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'],
  rw: ['Mutarama', 'Gashyantare', 'Werurwe', 'Mata', 'Gicurasi', 'Kamena', 'Nyakanga', 'Kanama', 'Nzeri', 'Ukwakira', 'Ugushyingo', 'Ukuboza'],
};
const DAYS: Record<ContractLang, Record<WeekDay, string>> = {
  en: { monday: 'Monday', tuesday: 'Tuesday', wednesday: 'Wednesday', thursday: 'Thursday', friday: 'Friday', saturday: 'Saturday', sunday: 'Sunday' },
  fr: { monday: 'lundi', tuesday: 'mardi', wednesday: 'mercredi', thursday: 'jeudi', friday: 'vendredi', saturday: 'samedi', sunday: 'dimanche' },
  rw: { monday: 'ku wa Mbere', tuesday: 'ku wa Kabiri', wednesday: 'ku wa Gatatu', thursday: 'ku wa Kane', friday: 'ku wa Gatanu', saturday: 'ku wa Gatandatu', sunday: 'ku Cyumweru' },
};

type Run = string | { text: string; bold?: boolean };
type Para = Run[];

export const OWNER_MODEL_LABEL: Record<ContractLang, Record<OwnerModel, string>> = {
  en: { guaranteed: 'Guaranteed: paid every week', shared: 'Shared risk: paid for the days the driver paid' },
  fr: { guaranteed: 'Garanti : payé chaque semaine', shared: 'Risque partagé : payé pour les jours payés par le chauffeur' },
  rw: { guaranteed: 'Byizewe: yishyurwa buri cyumweru', shared: 'Ingorane zisangiwe: yishyurwa iminsi umushoferi yishyuye' },
};

/** Every word of the agreement, per language. */
function texts(d: OwnerAgreementData) {
  const L = d.lang;
  const S = d.sample;
  const B = (text: string) => ({ text, bold: true });
  const date = (x: string | null) => {
    if (!x) return '____ / ____ / ________';
    const [y, m, day] = x.split('-').map(Number);
    return `${day} ${MONTHS[L][m - 1]} ${y}`;
  };
  const cur = L === 'en' ? 'RWF' : 'FRW';
  const amt = (n: number | null) => n == null
    ? `${SHORT} ${cur}`
    : L === 'en' ? `${num(n)} RWF (${enWords(n)} Rwandan francs)` : L === 'fr' ? `${num(n)} FRW (${frWords(n)} francs rwandais)` : `amafaranga y'u Rwanda ${num(n)} (${num(n)} FRW)`;
  const rates = [...new Set(d.cars.map((c) => c.daily))];
  const oneRate = !S && rates.length === 1 && rates[0] != null ? rates[0] : null;
  const rate = oneRate != null ? B(amt(oneRate)) : S ? B(amt(null)) : (L === 'en' ? 'the amount per day shown for it in the schedule above' : L === 'fr' ? 'le montant par jour indiqué pour lui au tableau ci-dessus' : "amafaranga y'umunsi ayigenewe mu mbonerahamwe iri haruguru");
  const weekly = oneRate != null ? B(amt(oneRate * d.paidDays)) : S ? B(amt(null)) : (L === 'en' ? 'as shown in the schedule' : L === 'fr' ? 'comme indiqué au tableau' : "nk'uko biri mu mbonerahamwe");
  const payDay = d.payDay ? DAYS[L][d.payDay] : SHORT;
  const days = String(d.paidDays);
  const o = d.owner;
  const company = o.type === 'company';
  const v = (s: string | null | undefined) => (s && s.trim()) || BLANK;

  if (L === 'rw') return {
    title: "AMASEZERANO YO GUCUNGA IMODOKA", no: 'No.', page: (p: number, n: number) => `Urupapuro ${p} kuri ${n}`, initials: "Intangiriro z'izina:",
    intro: `Aya masezerano akozwe i Kigali ku wa ${date(d.issuedOn)}, hagati ya:`,
    companyH: 'IKIGO', ownerH: "NYIR'IMODOKA",
    companyP: `TIN ${d.company.tin}, ${d.company.address}. Gihagarariwe n'Umuyobozi Mukuru. Hano hasi cyitwa "Kivu Ride".`,
    ownerP: company
      ? `TIN ${v(o.tin)}. Gihagarariwe na ${v(o.representative_name)}, ${v(o.representative_title)}. Hano hasi cyitwa "Nyir'imodoka".`
      : `Indangamuntu No. ${v(o.national_id)}. Hano hasi yitwa "Nyir'imodoka".`,
    f: { phone: 'Telefoni', email: 'Imeyili', address: 'Aderesi', bank: 'Banki', account: 'Nimero ya konti', accountName: "Konti yanditse kuri", model: 'Uburyo bwo kwishyurwa', start: 'Itariki yo gutangira', end: 'Itariki yo kurangira', payDay: 'Umunsi wo kwishyurwa' },
    sched: { title: "IMODOKA ZICUNGWA", plate: 'Pulaki', car: 'Ubwoko', year: 'Umwaka', chassis: 'Nimero ya shasi', colour: 'Ibara', day: 'Ku munsi', week: 'Mu cyumweru', fee: "Amafaranga yo gucunga, buri modoka, buri kwezi", onboarding: 'Gutangiza, buri modoka, inshuro imwe' },
    weekly: 'buri cyumweru',
    clauses: [
      ["Imodoka n'inshingano za Kivu Ride", [
        [`Nyir'imodoka aha Kivu Ride gucunga imodoka zanditswe mu mbonerahamwe iri haruguru, zigakora nka tagisi kuri porogaramu ya Kivu Ride. Kivu Ride ishaka, ihugura, ishyira ku modoka, igenzura kandi, igihe bibaye ngombwa, isimbuza abashoferi; yakira amafaranga abashoferi bishyura; ikurikirana imodoka ikoresheje GPS; itegura isuzuma n'isanwa ryazo; kandi igaha Nyir'imodoka raporo. Imodoka zikomeza kuba umutungo wa Nyir'imodoka igihe cyose.`],
        [`Buri modoka itangwa hamwe n'urufunguzo rwayo, ikarita y'umuhondo, ubwishingizi n'icyemezo cy'isuzuma (contrôle technique) bifite agaciro, kandi ku modoka y'amashanyarazi, ikarita yo gusharija. Uko imodoka imeze byandikwa ku rupapuro rwo kuyakira, rusinywa n'impande zombi kandi rukaba igice cy'aya masezerano.`],
      ]],
      ['Igihe amasezerano amara', [
        [`Aya masezerano amara `, B('umwaka umwe (1)'), `, kuva ku wa ${date(d.startDate)} kugeza ku wa ${date(d.endDate)}.`],
        [`Ntiyongera ubwayo. Nibura iminsi mirongo itatu (30) mbere y'uko arangira, impande zombi zihura zikareba uko umwaka washize wagenze - akazi k'imodoka, ubwishyu n'uko imodoka imeze - zigafata icyemezo cyanditse cyo kuyongera cyangwa kutayongera, n'ingingo azagenderaho. Niba imodoka igikomeje gucungwa nyuma y'itariki yo kurangira icyemezo kitarafatwa, aya masezerano akomeza kuyikurikizwaho ukwezi ku kundi, kugeza hasinywe andi cyangwa uruhande rumwe ruyahagaritse rubimenyesheje urundi mu nyandiko iminsi mirongo itatu (30) mbere.`],
      ]],
      ["Kwishyura Nyir'imodoka", [
        d.model === 'guaranteed'
          ? [`Kuri buri modoka, Kivu Ride yishyura Nyir'imodoka `, rate, ` ku munsi, iminsi ${days} mu cyumweru, ni ukuvuga `, weekly, ` mu cyumweru. `, B("Ayo mafaranga yishyurwa yose buri cyumweru, umushoferi yaba yishyuye Kivu Ride cyangwa atishyuye"), `: Kivu Ride ni yo yirengera ingorane zo kwishyuza umushoferi.`]
          : [`Kuri buri modoka, Kivu Ride yishyura Nyir'imodoka `, rate, ` `, B("kuri buri munsi umushoferi yishyuyemo Kivu Ride koko"), ` kuri iyo modoka, kugeza ku minsi ${days} mu cyumweru (ntibirenze `, weekly, ` mu cyumweru). Umunsi umushoferi atishyuye ntubarwa kuri Nyir'imodoka; iyo Kivu Ride iwishyuje nyuma, umugabane wa Nyir'imodoka wishyurwa hamwe n'ubwishyu bukurikiraho.`],
        [`Ubwishyu bukorwa buri cyumweru, `, B(payDay), `, ku cyumweru cyabanje, bushyirwa kuri konti ya Nyir'imodoka yanditse haruguru. Kivu Ride yohereza raporo y'ubwishyu buri gihe yishyuye.`],
        [`Nta bwishyu bubarwa ku munsi imodoka idashobora gukora kubera impamvu ijyanye na yo ubwayo: isuzuma, gupfa cyangwa gusanwa, cyangwa ibyangombwa (ubwishingizi, isuzuma, uruhushya rwa RURA cyangwa ibindi) bibura cyangwa byarengeje igihe.`],
      ]],
      ["Amafaranga yo gucunga n'ayo gutangiza", [
        [B('Gucunga: '), B(amt(d.monthlyFee)), ` kuri buri modoka buri kwezi, y'imicungire ikorwa na Kivu Ride. Akurwa ku bwishyu bwa Nyir'imodoka mu cyumweru cya mbere cya buri kwezi; iyo butayahagije, Nyir'imodoka yishyura asigaye mu minsi 7.`],
        [B('Gutangiza: '), B(amt(d.onboardingFee)), ` kuri buri modoka, inshuro imwe, yishyurwa mbere y'uko imodoka itangira gukora, y'igikoresho cya GPS (tracker) no kugishyiramo, n'ibirango bya Kivu Ride. Tracker iguma mu modoka kandi igahora ikora igihe cyose imodoka icungwa.`],
      ]],
      ["Ibyo Nyir'imodoka yishyura", [
        [`Nyir'imodoka yishyura ibisabwa n'imodoka ubwayo: ubwishingizi bwuzuye bw'imodoka itwara abagenzi (tagisi), isuzuma ry'imodoka (contrôle technique), uruhushya rwa RURA, kwandikisha imodoka n'ibindi byangombwa bisabwa n'amategeko, hamwe n'isuzuma risanzwe, gusana, amapine na batiri. Isuzuma n'isanwa bikorerwa mu igaraje ryumvikanyweho na Kivu Ride, ari na yo ibitegura, kandi ikamenyesha Nyir'imodoka igiciro mbere y'isanwa iryo ari ryo ryose ritari isuzuma risanzwe.`],
        [`Nyir'imodoka atuma ibyo byangombwa bihora bifite agaciro kandi agaha Kivu Ride kopi ya buri kimwe cyavuguruwe. Kivu Ride ishobora guhagarika imodoka ifite icyangombwa cyarengeje igihe kugeza kivuguruwe.`],
      ]],
      ["Imikoreshereze, abashoferi n'amande", [
        [`Abashoferi bashyizweho na Kivu Ride bafite amasezerano yanditse ni bo bonyine batwara imodoka, kuri porogaramu ya Kivu Ride no mu yindi mirimo ya Kivu Ride yo gutwara abantu. Nyir'imodoka ntayitwara, ntayitiza kandi ntayikoresha igihe icungwa, keretse abyumvikanyeho na Kivu Ride mu nyandiko.`],
        [`Amande yo mu muhanda n'ayo guparika yatanzwe imodoka iri mu maboko y'umushoferi wa Kivu Ride yishyurwa n'uwo mushoferi cyangwa na Kivu Ride, ntiyishyurwa na Nyir'imodoka.`],
      ]],
      ["Impanuka, ubujura n'ibyangiritse", [
        [`Kivu Ride imenyesha Nyir'imodoka mu masaha makumyabiri n'ane (24) impanuka, ubujura, ibyangiritse bikomeye cyangwa ifatwa ry'imodoka, kandi ikurikirana na we raporo ya Polisi n'isaba ry'ubwishingizi.`],
        [`Ibyangiritse bibanza kwishyuzwa ubwishingizi. Amafaranga ubwishingizi busiga ku wishingiwe (franchise) n'ibyangiritse ubwishingizi butishyura byishyuzwa umushoferi iyo ari we wakoze ikosa; Kivu Ride irayakira ikayaha Nyir'imodoka. Mu bindi bihe, ni ibya Nyir'imodoka nk'irindi sanwa ryose.`],
      ]],
      ["Guhagarika amasezerano mbere y'igihe", [
        [`Buri ruhande rushobora guhagarika aya masezerano mbere y'igihe cyayo iyo urundi rwayishe bikomeye kandi rukaba rutakosoye mu minsi cumi n'ine (14) rumaze kubimenyeshwa mu nyandiko. Kivu Ride ishobora kandi guhita ihagarika gucunga imodoka idafite ibyangombwa bifite agaciro cyangwa itameze neza ku buryo yatwarwa nta mpungenge.`],
        [`Iyo Nyir'imodoka ashaka gusubirana imodoka mbere y'igihe (urugero, kuyigurisha), abimenyesha Kivu Ride mu nyandiko iminsi mirongo itatu (30) mbere. Amafaranga yo gutangiza ntasubizwa.`],
        [`Iyo imicungire y'imodoka irangiye, Kivu Ride iyisubiza hamwe n'urufunguzo n'ibyangombwa byayo mu minsi 7, imeze nk'uko yayakiriye uretse gusaza bisanzwe, hanyuma mu minsi cumi n'ine (14) ikohereza raporo ya nyuma kandi ikishyura ibisigaye, ikuyemo ibyo Nyir'imodoka agisigayemo.`],
      ]],
      ["Raporo n'ibanga", [
        [`Kivu Ride ibika inyandiko zuzuye z'akazi ka buri modoka, ubwishyu bw'abashoferi, ubwishyu bwa Nyir'imodoka n'amafaranga yo gucunga, kandi iha Nyir'imodoka raporo buri gihe imwishyuye n'igihe cyose ayisabye. Buri ruhande rugira ibanga amakuru y'ubucuruzi n'ay'umuntu ku giti cye y'urundi.`],
      ]],
      ['Ibindi', [
        [`Impande zombi ni izigenga: aya masezerano ntazigira abafatanyabikorwa, kandi ntagira Nyir'imodoka umukoresha w'abashoferi. Buri ruhande rwishyura imisoro yarwo ku byo rwinjiza. Impinduka kuri aya masezerano zemerwa gusa iyo zanditswe zigasinywa n'impande zombi. Aya masezerano agengwa n'amategeko y'u Rwanda; impande zombi zibanza gukemura amakimbirane mu bwumvikane, bitashoboka akajyanwa mu nkiko zibifitiye ububasha i Kigali. Akozwe mu kopi ebyiri, buri ruhande rufata imwe.`],
      ]],
    ] as [string, Para[]][],
    sign: { owner: "Nyir'imodoka", rep: 'Uhagarariye ikigo', id: 'Indangamuntu', company: 'Mu izina rya Kivu Ride', role: 'Umuyobozi Mukuru', signature: 'Umukono', stamp: "kashe y'ikigo", date: 'Itariki:' },
  };

  if (L === 'fr') return {
    title: 'CONTRAT DE GESTION DE VÉHICULES', no: 'N°', page: (p: number, n: number) => `Page ${p} sur ${n}`, initials: 'Initiales :',
    intro: `Le présent contrat est conclu à Kigali le ${date(d.issuedOn)}, entre :`,
    companyH: 'LA SOCIÉTÉ', ownerH: 'LE PROPRIÉTAIRE',
    companyP: `NIF ${d.company.tin}, ${d.company.address}. Représentée par son Directeur Général. Ci-après « Kivu Ride ».`,
    ownerP: company
      ? `NIF ${v(o.tin)}. Représentée par ${v(o.representative_name)}, ${v(o.representative_title)}. Ci-après « le Propriétaire ».`
      : `Carte d'identité n° ${v(o.national_id)}. Ci-après « le Propriétaire ».`,
    f: { phone: 'Téléphone', email: 'E-mail', address: 'Adresse', bank: 'Banque', account: 'Numéro de compte', accountName: 'Titulaire du compte', model: 'Mode de paiement', start: 'Date de début', end: 'Date de fin', payDay: 'Jour de paiement' },
    sched: { title: 'VÉHICULES EN GESTION', plate: 'Plaque', car: 'Marque et modèle', year: 'Année', chassis: 'N° de châssis', colour: 'Couleur', day: 'Par jour', week: 'Par semaine', fee: 'Frais de gestion, par véhicule et par mois', onboarding: 'Mise en service, par véhicule, une fois' },
    weekly: 'chaque',
    clauses: [
      ['Les véhicules et le rôle de Kivu Ride', [
        [`Le Propriétaire confie à Kivu Ride la gestion du ou des véhicules figurant au tableau ci-dessus, exploités comme taxis sur l'application Kivu Ride. Kivu Ride recrute, forme, affecte, encadre et, au besoin, remplace les chauffeurs ; encaisse les versements des chauffeurs ; suit les véhicules par GPS ; organise leur entretien ; et rend compte au Propriétaire. Les véhicules restent à tout moment la propriété du Propriétaire.`],
        [`Chaque véhicule est remis avec ses clés, sa carte jaune (carte d'immatriculation), une assurance et un contrôle technique valides et, pour un véhicule électrique, sa carte de recharge. Son état est consigné sur une fiche de remise signée par les deux parties, qui fait partie du présent contrat.`],
      ]],
      ['Durée', [
        [`Le présent contrat est conclu pour `, B('une durée d\'un (1) an'), `, du ${date(d.startDate)} au ${date(d.endDate)}.`],
        [`Il ne se renouvelle pas automatiquement. Au moins trente (30) jours avant son terme, les parties se rencontrent pour faire le bilan de l'année écoulée - travail du véhicule, paiements et état - et décident par écrit de le renouveler ou non, et à quelles conditions. Si un véhicule reste en gestion après le terme pendant cette décision, le présent contrat continue de s'appliquer, de mois en mois, jusqu'à la signature d'un nouveau contrat ou jusqu'à ce que l'une des parties y mette fin par écrit avec un préavis de trente (30) jours.`],
      ]],
      ['Paiements au Propriétaire', [
        d.model === 'guaranteed'
          ? [`Pour chaque véhicule, Kivu Ride verse au Propriétaire `, rate, ` par jour, ${days} jours par semaine, soit `, weekly, ` par semaine. `, B('Ce montant est payé en totalité chaque semaine, que le chauffeur ait payé Kivu Ride ou non'), ` : Kivu Ride supporte le risque de recouvrement auprès du chauffeur.`]
          : [`Pour chaque véhicule, Kivu Ride verse au Propriétaire `, rate, ` `, B('pour chaque jour où le chauffeur a effectivement payé Kivu Ride'), ` pour ce véhicule, dans la limite de ${days} jours par semaine (au plus `, weekly, ` par semaine). Un jour non payé par le chauffeur n'est pas dû au Propriétaire ; lorsque Kivu Ride le recouvre plus tard, la part du Propriétaire est versée avec le paiement suivant.`],
        [`Les paiements sont faits chaque semaine, le `, B(payDay), `, pour la semaine précédente, par virement sur le compte du Propriétaire indiqué ci-dessus. Kivu Ride envoie un relevé avec chaque paiement.`],
        [`Aucun paiement n'est dû pour un jour où le véhicule ne peut pas travailler pour une raison liée au véhicule lui-même : entretien, panne ou réparation, ou documents (assurance, contrôle technique, licence RURA ou autres) manquants ou expirés.`],
      ]],
      ['Frais de gestion et de mise en service', [
        [B('Gestion : '), B(amt(d.monthlyFee)), ` par véhicule et par mois, pour la gestion assurée par Kivu Ride. Ils sont retenus sur les paiements au Propriétaire la première semaine de chaque mois ; s'ils ne suffisent pas, le Propriétaire paie le solde sous 7 jours.`],
        [B('Mise en service : '), B(amt(d.onboardingFee)), ` par véhicule, une seule fois, payés avant que le véhicule ne commence à travailler, pour le traceur GPS et son installation et pour le marquage Kivu Ride. Le traceur reste installé et allumé tant que le véhicule est en gestion.`],
      ]],
      ['Frais à la charge du Propriétaire', [
        [`Le Propriétaire paie les frais propres au véhicule : l'assurance tous risques pour un usage taxi (transport de personnes), le contrôle technique, la licence RURA, l'immatriculation et les autres documents légaux, ainsi que l'entretien, les réparations, les pneus et les batteries. L'entretien et les réparations sont faits dans un garage convenu avec Kivu Ride, qui les organise et informe le Propriétaire du coût avant toute réparation autre que l'entretien courant.`],
        [`Le Propriétaire maintient ces documents valides et remet à Kivu Ride une copie de chaque renouvellement. Kivu Ride peut immobiliser un véhicule dont un document a expiré jusqu'à son renouvellement.`],
      ]],
      ['Utilisation, chauffeurs et amendes', [
        [`Seuls les chauffeurs placés par Kivu Ride, sous contrat écrit, conduisent le véhicule, pour l'application Kivu Ride et les autres services de transport de Kivu Ride. Le Propriétaire ne conduit pas, ne prête pas et n'utilise pas le véhicule pendant qu'il est en gestion, sauf accord écrit de Kivu Ride.`],
        [`Les amendes de circulation et de stationnement encourues pendant qu'un chauffeur de Kivu Ride a le véhicule sont payées par ce chauffeur ou par Kivu Ride, jamais par le Propriétaire.`],
      ]],
      ['Accidents, vol et dommages', [
        [`Kivu Ride informe le Propriétaire dans les vingt-quatre (24) heures de tout accident, vol, dommage important ou mise en fourrière, et s'occupe avec lui du constat de police et de la déclaration d'assurance.`],
        [`Les dommages sont d'abord réclamés à l'assurance. La franchise, et les dommages que l'assurance ne couvre pas, sont recouvrés auprès du chauffeur lorsqu'il est en faute ; Kivu Ride les encaisse et les reverse au Propriétaire. Dans les autres cas, ils sont à la charge du Propriétaire, comme toute réparation.`],
      ]],
      ['Fin anticipée', [
        [`Chaque partie peut mettre fin au présent contrat avant son terme si l'autre partie y manque gravement et n'y remédie pas dans les quatorze (14) jours suivant une notification écrite. Kivu Ride peut aussi cesser immédiatement de gérer un véhicule dont les documents ne sont pas tenus à jour ou qui n'est pas en état de rouler en sécurité.`],
        [`Si le Propriétaire veut reprendre un véhicule avant le terme (par exemple pour le vendre), il en informe Kivu Ride par écrit trente (30) jours à l'avance. Les frais de mise en service ne sont pas remboursés.`],
        [`Lorsque la gestion d'un véhicule prend fin, Kivu Ride le restitue avec ses clés et ses documents sous 7 jours, dans l'état constaté à la remise hors usure normale, puis envoie sous quatorze (14) jours le relevé final et paie ce qui reste dû, déduction faite de ce que le Propriétaire doit encore.`],
      ]],
      ['Relevés et confidentialité', [
        [`Kivu Ride tient un registre complet du travail de chaque véhicule, des versements des chauffeurs, des paiements au Propriétaire et des frais, et remet au Propriétaire un relevé avec chaque paiement et sur demande. Chaque partie garde confidentielles les informations commerciales et personnelles de l'autre.`],
      ]],
      ['Dispositions générales', [
        [`Les parties sont indépendantes : le présent contrat ne crée pas de société entre elles et ne fait pas du Propriétaire l'employeur des chauffeurs. Chaque partie paie ses propres impôts sur ses propres revenus. Toute modification n'est valable que par écrit et signée par les deux parties. Le contrat est régi par le droit rwandais ; les parties cherchent d'abord un règlement à l'amiable, puis saisissent les juridictions compétentes de Kigali. Il est établi en deux exemplaires, un pour chaque partie.`],
      ]],
    ] as [string, Para[]][],
    sign: { owner: 'Le Propriétaire', rep: 'Représentant', id: "Carte d'identité", company: 'Pour Kivu Ride', role: 'Directeur Général', signature: 'Signature', stamp: 'cachet', date: 'Date :' },
  };

  return {
    title: 'VEHICLE MANAGEMENT AGREEMENT', no: 'No.', page: (p: number, n: number) => `Page ${p} of ${n}`, initials: 'Initials:',
    intro: `This agreement is made in Kigali on ${date(d.issuedOn)}, between:`,
    companyH: 'THE COMPANY', ownerH: 'THE OWNER',
    companyP: `TIN ${d.company.tin}, ${d.company.address}. Represented by its Managing Director. Called "Kivu Ride" below.`,
    ownerP: company
      ? `TIN ${v(o.tin)}. Represented by ${v(o.representative_name)}, ${v(o.representative_title)}. Called "the Owner" below.`
      : `National ID ${v(o.national_id)}. Called "the Owner" below.`,
    f: { phone: 'Phone', email: 'Email', address: 'Address', bank: 'Bank', account: 'Account number', accountName: 'Account in the name of', model: 'How the Owner is paid', start: 'Start date', end: 'End date', payDay: 'Paid every' },
    sched: { title: 'VEHICLES UNDER MANAGEMENT', plate: 'Plate', car: 'Make and model', year: 'Year', chassis: 'Chassis no.', colour: 'Colour', day: 'Per day', week: 'Per week', fee: 'Management fee, per vehicle per month', onboarding: 'Onboarding, per vehicle, once' },
    weekly: 'every',
    clauses: [
      ['The vehicles and what Kivu Ride does', [
        [`The Owner entrusts to Kivu Ride the management of the vehicle(s) listed in the schedule above, to be operated as taxis on the Kivu Ride app. Kivu Ride recruits, trains, assigns, supervises and, when needed, replaces the drivers; collects the drivers' payments; tracks the vehicles by GPS; organises their servicing; and reports to the Owner. The vehicles remain the Owner's property at all times.`],
        [`Each vehicle is handed over with its keys, yellow card (registration), valid insurance and technical inspection and, for an electric vehicle, its charging card. Its condition is recorded on a handover checklist signed by both parties, which forms part of this agreement.`],
      ]],
      ['Duration', [
        [`This agreement runs for `, B('one (1) year'), `, from ${date(d.startDate)} to ${date(d.endDate)}.`],
        [`It does not renew by itself. At least thirty (30) days before it ends, the parties meet to review the past year - the vehicle's work, the payments and its condition - and decide in writing whether to renew it, and on what terms. If a vehicle is still under management after the end date while they decide, this agreement keeps applying to it, month by month, until a new agreement is signed or either party ends it with thirty (30) days' notice in writing.`],
      ]],
      ['Payments to the Owner', [
        d.model === 'guaranteed'
          ? [`For each vehicle, Kivu Ride pays the Owner `, rate, ` per day, for ${days} days a week, that is `, weekly, ` per week. `, B('The Owner is paid this in full every week, whether or not the driver has paid Kivu Ride'), `: Kivu Ride carries the risk of collecting from the driver.`]
          : [`For each vehicle, Kivu Ride pays the Owner `, rate, ` `, B('for each day the driver actually paid Kivu Ride'), ` for that vehicle, up to ${days} days a week (at most `, weekly, ` per week). A day the driver did not pay is not owed to the Owner; when Kivu Ride recovers it later, the Owner's share is paid with the next payment.`],
        [`Payments are made every week, on `, B(payDay), `, for the week before, by transfer to the Owner's account shown above. Kivu Ride sends a statement with each payment.`],
        [`No payment is due for a day the vehicle cannot work for a reason of its own: servicing, a breakdown or repairs, or papers (insurance, inspection, RURA licence or others) missing or expired.`],
      ]],
      ['Management and onboarding fees', [
        [B('Management: '), B(amt(d.monthlyFee)), ` per vehicle per month, for Kivu Ride's management. It is taken from the Owner's payments in the first week of each month; when they do not cover it, the Owner pays the rest within 7 days.`],
        [B('Onboarding: '), B(amt(d.onboardingFee)), ` per vehicle, once, paid before the vehicle starts working, for the GPS tracker and its installation and for the Kivu Ride branding. The tracker stays fitted and switched on for as long as the vehicle is under management.`],
      ]],
      ['Costs the Owner pays', [
        [`The Owner pays the vehicle's own costs: comprehensive insurance for taxi (passenger) use, technical inspection, the RURA licence, registration and other legal papers, and its servicing, repairs, tyres and batteries. Servicing and repairs are done at a garage agreed with Kivu Ride, which arranges them and tells the Owner the cost before any repair beyond routine servicing.`],
        [`The Owner keeps these papers valid and gives Kivu Ride a copy of each renewal. Kivu Ride may keep a vehicle off the road while one of its papers is expired, until it is renewed.`],
      ]],
      ['Use, drivers and fines', [
        [`Only drivers placed by Kivu Ride, under a written driver agreement, drive the vehicle, for the Kivu Ride app and Kivu Ride's other passenger services. The Owner does not drive, lend or use the vehicle while it is under management, unless agreed in writing with Kivu Ride.`],
        [`Traffic and parking fines incurred while a Kivu Ride driver has the vehicle are paid by that driver or by Kivu Ride, never by the Owner.`],
      ]],
      ['Accidents, theft and damage', [
        [`Kivu Ride tells the Owner within twenty-four (24) hours of any accident, theft, serious damage or impounding, and handles the police report and the insurance claim with the Owner.`],
        [`Damage is first claimed from the insurance. The excess, and damage the insurance does not cover, is recovered from the driver when the driver was at fault; Kivu Ride collects it and passes it on to the Owner. Otherwise it is the Owner's cost, like any repair.`],
      ]],
      ['Ending early', [
        [`Either party may end this agreement before its end date if the other seriously breaches it and does not put it right within fourteen (14) days of being told in writing. Kivu Ride may also stop managing a vehicle at once if its papers are not kept valid or it is not safe to drive.`],
        [`If the Owner wants a vehicle back before the end date (for example to sell it), the Owner tells Kivu Ride in writing thirty (30) days before. The onboarding fee is not refunded.`],
        [`When management of a vehicle ends, Kivu Ride returns it with its keys and papers within 7 days, in the condition recorded at handover apart from normal wear, and within fourteen (14) days sends the final statement and pays what is still due, less anything the Owner still owes.`],
      ]],
      ['Records and confidentiality', [
        [`Kivu Ride keeps a full record of each vehicle's work, the drivers' payments, the payments to the Owner and the fees, and gives the Owner a statement with each payment and whenever asked. Each party keeps the other's business and personal information confidential.`],
      ]],
      ['General', [
        [`The parties are independent: this agreement does not make them partners, and does not make the Owner the drivers' employer. Each party pays its own taxes on its own income. Changes to this agreement are valid only in writing, signed by both parties. This agreement is governed by the laws of Rwanda; the parties first try to settle any dispute amicably, then before the competent courts in Kigali. It is made in two copies, one for each party.`],
      ]],
    ] as [string, Para[]][],
    sign: { owner: 'The Owner', rep: 'Represented by', id: 'National ID', company: 'On behalf of Kivu Ride', role: 'Managing Director', signature: 'Signature', stamp: 'stamp', date: 'Date:' },
  };
}

export function ownerAgreementDoc(d: OwnerAgreementData, img: OwnerAgreementImages) {
  const c = d.company;
  const T = texts(d);
  const S = d.sample;
  const o = d.owner;
  const company = o.type === 'company';
  const v = (s: string | null | undefined) => (s && s.trim()) || (S ? BLANK : '-');
  const dateShort = (x: string | null) => {
    if (!x) return '___ / ___ / _____';
    const [y, m, day] = x.split('-').map(Number);
    return `${day} ${MONTHS[d.lang][m - 1]} ${y}`;
  };
  const cur = d.lang === 'en' ? 'RWF' : 'FRW';
  const money = (n: number | null) => (n == null ? `${SHORT} ${cur}` : `${num(n)} ${cur}`);

  const label = (t: string) => ({ text: t, fontSize: 7, color: MUTED, margin: [0, 0, 0, 1] });
  const val = (t: string) => ({ text: t || '-', fontSize: 9, bold: true, color: NAVY });
  const cell = (l: string, x: string) => ({ stack: [label(l), val(x)], margin: [0, 2, 0, 2] });
  const lines = { hLineWidth: (i: number, node: { table: { body: unknown[] } }) => (i === 0 || i === node.table.body.length ? 0 : 0.6), vLineWidth: () => 0, hLineColor: () => LINE, paddingLeft: () => 0 };

  const BOX_H = 84;
  const box = () => ({ canvas: [{ type: 'rect', x: 0, y: 0, w: 235, h: BOX_H, r: 6, lineColor: LINE, lineWidth: 1 }] });

  const ownerSign = {
    stack: [
      { text: T.sign.owner, bold: true, fontSize: 9, color: NAVY },
      { text: v(o.full_name), fontSize: 8, color: MUTED, margin: [0, 2, 0, 0] },
      { text: company ? `${T.sign.rep} ${v(o.representative_name)}, ${v(o.representative_title)}` : `${T.sign.id} ${v(o.national_id)}`, fontSize: 8, color: MUTED, margin: [0, 2, 0, 0] },
      { ...box(), margin: [0, 6, 0, 2] },
      { text: company ? `${T.sign.signature} · ${T.sign.stamp}` : T.sign.signature, fontSize: 7, color: MUTED },
      { text: T.sign.date, fontSize: 8, color: MUTED, margin: [0, 8, 0, 0] },
    ],
  };
  const signed = !S && !d.draft && (img.signature || img.stamp);
  const companySign = {
    stack: [
      { text: T.sign.company, bold: true, fontSize: 9, color: NAVY },
      { text: T.sign.role, fontSize: 8, color: MUTED, margin: [0, 2, 0, 0] },
      { text: ' ', fontSize: 8, margin: [0, 2, 0, 0] },
      { ...box(), margin: [0, 6, 0, 2] },
      ...(signed ? [{
        margin: [0, -(BOX_H + 2), 0, 2], columnGap: 0, height: BOX_H,
        columns: [
          img.signature ? { image: img.signature, width: 138, margin: [14, 20, 0, 0] } : { text: '', width: 152 },
          img.stamp ? { image: img.stamp, width: 82, margin: [6, 1, 0, 0] } : { text: '' },
        ],
      }] : []),
      { text: `${T.sign.signature} · ${T.sign.stamp}`, fontSize: 7, color: MUTED },
      { text: `${T.sign.date} ${dateShort(d.issuedOn)}`, fontSize: 8, color: MUTED, margin: [0, 8, 0, 0] },
    ],
  };

  // The schedule: one row per car, blank rows in a sample.
  const cars: OwnerAgreementCar[] = d.cars.length ? d.cars : [];
  const sampleRows = S && !cars.length ? 3 : 0;
  const th = (t: string, right = false) => ({ text: t, fontSize: 7, bold: true, color: MUTED, alignment: right ? 'right' : 'left' });
  const td = (t: string, right = false, bold = false) => ({ text: t, fontSize: 8.4, color: NAVY, bold, alignment: right ? 'right' : 'left' });
  const schedule = {
    margin: [0, 8, 0, 0],
    stack: [
      { text: T.sched.title, bold: true, fontSize: 8, color: GREEN, margin: [0, 0, 0, 3] },
      {
        table: {
          headerRows: 1,
          widths: [12, 58, '*', 30, 96, 42, 58, 62],
          body: [
            ['#', T.sched.plate, T.sched.car, T.sched.year, T.sched.chassis, T.sched.colour].map((h) => th(h)).concat([th(T.sched.day, true), th(T.sched.week, true)]),
            ...cars.map((x, i) => [
              td(String(i + 1)), td(x.plate, false, true), td([x.make, x.model].filter(Boolean).join(' ') || '-'), td(x.year ? String(x.year) : '-'),
              td(x.chassis || '-'), td(x.colour || '-'), td(money(x.daily), true), td(x.daily == null ? money(null) : money(x.daily * d.paidDays), true, true),
            ]),
            ...Array.from({ length: sampleRows }, (_, i) => [td(String(i + 1)), td(''), td(''), td(''), td(''), td(''), td(money(null), true), td(money(null), true)]),
          ],
        },
        layout: { hLineWidth: (i: number) => (i === 1 ? 0.8 : i === 0 ? 0 : 0.4), vLineWidth: () => 0, hLineColor: (i: number) => (i === 1 ? GREEN : LINE), paddingTop: () => 3, paddingBottom: () => 3, fillColor: (i: number) => (i === 0 ? TINT : null) },
      },
      {
        margin: [0, 4, 0, 0],
        table: { widths: ['*', '*'], body: [[cell(T.sched.fee, money(d.monthlyFee)), cell(T.sched.onboarding, money(d.onboardingFee))]] },
        layout: lines,
      },
    ],
  };

  return {
    pageSize: 'A4',
    pageMargins: [40, 92, 40, 44],
    info: { title: `${T.title} ${d.number} · ${o.full_name || 'Sample'}`, author: c.legal_name, subject: T.title },
    defaultStyle: { fontSize: 8.6, lineHeight: 1.18, color: '#1F2A37' },
    ...(S || d.draft ? { watermark: { text: S ? (d.lang === 'rw' ? 'URUGERO' : d.lang === 'fr' ? 'MODÈLE' : 'SAMPLE') : (d.lang === 'rw' ? 'IGERAGEZA' : d.lang === 'fr' ? 'BROUILLON' : 'DRAFT'), color: GREEN, opacity: 0.06, bold: true } } : {}),
    header: (page: number, pages: number) => ({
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
                { text: T.title, bold: true, fontSize: 11, color: GREEN, alignment: 'right' },
                { text: `${T.no} ${d.number}`, fontSize: 8, color: NAVY, alignment: 'right' },
                { text: T.page(page, pages), fontSize: 7.5, color: MUTED, alignment: 'right' },
              ], width: 220, margin: [0, 4, 0, 0],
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
        { text: `${T.initials} ______  ______`, fontSize: 7, color: MUTED, alignment: 'right' },
      ],
    }),
    content: [
      { text: T.intro, margin: [0, 0, 0, 4] },
      {
        table: {
          widths: ['*', '*'],
          body: [[
            { stack: [{ text: T.companyH, bold: true, fontSize: 8, color: GREEN }, val(c.legal_name), { text: T.companyP, fontSize: 8 }], fillColor: TINT, margin: [6, 5, 6, 5] },
            { stack: [{ text: T.ownerH, bold: true, fontSize: 8, color: GREEN }, val(v(o.full_name)), { text: T.ownerP, fontSize: 8 }], fillColor: TINT, margin: [6, 5, 6, 5] },
          ]],
        },
        layout: { hLineWidth: () => 0, vLineWidth: (i: number) => (i === 1 ? 6 : 0), vLineColor: () => '#FFFFFF' },
      },
      {
        margin: [0, 6, 0, 0],
        table: {
          widths: ['*', '*', '*'],
          body: [
            [cell(T.f.phone, v(o.phone)), cell(T.f.email, v(o.email)), cell(T.f.address, v(o.address))],
            [cell(T.f.bank, v(d.bank.bank_name)), cell(T.f.account, v(d.bank.account_number)), cell(T.f.accountName, v(d.bank.account_name))],
            [cell(T.f.model, OWNER_MODEL_LABEL[d.lang][d.model]), cell(`${T.f.start} · ${T.f.end}`, `${dateShort(d.startDate)} - ${dateShort(d.endDate)}`), cell(T.f.payDay, d.payDay ? DAYS[d.lang][d.payDay].replace(/^ku (wa )?/, '').replace(/^\w/, (x) => x.toUpperCase()) : SHORT)],
          ],
        },
        layout: lines,
      },
      schedule,
      ...T.clauses.map(([title, paras], i) => ({
        stack: [
          { text: `${i + 1}. ${title}`, bold: true, fontSize: 9.5, color: GREEN, margin: [0, 6, 0, 2] },
          ...paras.map((p) => ({ text: p, margin: [0, 0, 0, 2] })),
        ],
      })),
      { margin: [0, 14, 0, 0], unbreakable: true, columns: [ownerSign, companySign], columnGap: 25 },
    ],
  };
}

/** Builds the PDF in the browser; returns it as a Blob (to store or show) and its file name. */
export async function ownerAgreementBlob(d: OwnerAgreementData, signing: { signature: string | null; stamp: string | null }) {
  const { getPdfMake, getLogoDataUrl } = await import('./pdfmake.ts');
  const [pdfMake, logo] = await Promise.all([getPdfMake(), getLogoDataUrl()]);
  const safe = (d.owner.full_name || 'Sample').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '');
  const blob: Blob = await new Promise((res) => pdfMake.createPdf(ownerAgreementDoc(d, { logo, ...signing })).getBlob(res));
  return { blob, name: `Kivu-Ride-Management-Agreement-${d.lang.toUpperCase()}-${safe}-${d.number}.pdf` };
}
