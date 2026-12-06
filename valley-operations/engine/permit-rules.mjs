export const sources = {
  state: 'https://www.dshs.texas.gov/retail-food-establishments/permits-retail-food-establishments/mobile-food-vendors',
  city: 'https://www.mcallen.net/departments/code',
  spanish: 'https://www.dshs.texas.gov/es/retail-food-establishments/permits-retail-food-establishments/mobile-food-vendors'
};

const license = {
  id: 'license', revision: '2026-07-01', source: 'state',
  en: ['Apply for your Texas mobile food vendor license', 'Use the DSHS mobile food vendor page to start your application and check the latest fees and instructions.'],
  es: ['Solicita tu licencia estatal de vendedor móvil de alimentos', 'Usa la página de DSHS para iniciar tu solicitud y consultar las tarifas e instrucciones vigentes.'],
};
const menu = {
  id: 'menu', revision: '2026-07-01', source: 'state',
  en: ['Confirm your license type with DSHS', 'Write down your menu and how food is prepared, stored and served. DSHS assigns the license type based on food preparation activities.'],
  es: ['Confirma el tipo de licencia con DSHS', 'Anota tu menú y cómo preparas, almacenas y sirves los alimentos. DSHS asigna el tipo de licencia según las actividades de preparación.'],
};
const inspection = {
  id: 'inspection', revision: '2026-07-01', source: 'state',
  en: ['Plan for the pre-licensing inspection', 'Follow the instructions DSHS sends after it processes your application. Confirm what you can do while waiting for inspection.'],
  es: ['Prepárate para la inspección previa a la licencia', 'Sigue las instrucciones que te envíe DSHS después de procesar tu solicitud. Confirma qué puedes hacer mientras esperas la inspección.'],
};
const prior = {
  id: 'prior', revision: '2026-07-01', source: 'state',
  en: ['Have proof of your existing Texas local license ready', 'Review the DSHS transition instructions for existing license holders and include proof when you apply if those instructions apply to you.'],
  es: ['Ten a la mano el comprobante de tu licencia local vigente en Texas', 'Revisa las instrucciones de transición de DSHS e incluye el comprobante al solicitar la licencia si te corresponden.'],
};
const location = {
  id: 'location', revision: '2026-07-01', source: 'city',
  en: ['Confirm your proposed location with McAllen', 'Give the city the address where you plan to operate and ask which site, zoning or operating rules apply there.'],
  es: ['Confirma tu ubicación propuesta con McAllen', 'Proporciona a la ciudad la dirección donde planeas operar y pregunta qué reglas de ubicación, zonificación u operación se aplican.'],
};
const event = {
  id: 'event', revision: '2026-07-01', source: 'city',
  en: ['Ask about requirements for the specific event', 'Check with the event organizer and McAllen Health & Code Enforcement about site access and any event-specific requirements.'],
  es: ['Pregunta por los requisitos del evento', 'Consulta al organizador y al departamento de Salud y Cumplimiento de Códigos de McAllen sobre el acceso al sitio y los requisitos del evento.'],
};
const prep = {
  shelf: ['Review Type I guidance for lower-risk foods.', 'Consulta la guía de Tipo I para alimentos de menor riesgo.'],
  limited: ['Review Type II guidance for limited handling or preparation.', 'Consulta la guía de Tipo II para manipulación o preparación limitada.'],
  cooked: ['Review Type III guidance for cooking and holding food on the vehicle.', 'Consulta la guía de Tipo III para cocinar y mantener alimentos en el vehículo.'],
  unsure: ['Ask DSHS to help classify your food preparation activity.', 'Pide a DSHS que te ayude a clasificar tu actividad de preparación de alimentos.'],
};

export function makePacket({ preparation, existing, operating }) {
  const rule = {...menu, revision: menu.revision + ':' + preparation};
  rule.en = [menu.en[0], menu.en[1] + ' ' + prep[preparation][0]];
  rule.es = [menu.es[0], menu.es[1] + ' ' + prep[preparation][1]];
  return [rule, license, ...(existing === 'yes' ? [prior] : []), inspection,
    location, ...(operating === 'event' ? [event] : [])];
}

export function packetChanges(previous, current) {
  if (!previous) return {added: [], changed: [], removed: []};
  const before = new Map(previous.map(rule => [rule.id, rule]));
  const after = new Map(current.map(rule => [rule.id, rule]));
  return {
    added: current.filter(rule => !before.has(rule.id)),
    changed: current.filter(rule => before.has(rule.id) &&
      JSON.stringify(rule) !== JSON.stringify(before.get(rule.id)))
      .map(rule => [before.get(rule.id), rule]),
    removed: previous.filter(rule => !after.has(rule.id)),
  };
}
