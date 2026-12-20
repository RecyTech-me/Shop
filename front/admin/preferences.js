// Local demonstration only. Never request or persist credentials here.
const shopPreferences = {
  name: 'RecyTech',
  support: 'contact@recytech.me',
  billing: '',
  sender: '',
  sameAddress: true,
  lightFee: shippingRules.lightFee,
  heavyFee: shippingRules.heavyFee,
  lightLimit: shippingRules.lightLimit / 1000,
  limit: shippingRules.limit / 1000,
  packaging: shippingRules.packaging / 1000,
  cash: true,
  bitcoin: true,
  card: true,
  transfer: true,
  cashRate: 10,
  bitcoinRate: 10,
  holder: '',
  iban: '',
  bank: '',
  bic: '',
  onlineMinutes: 60,
  transferDays: 7,
  fromName: 'RecyTech',
  fromEmail: 'contact@recytech.me',
  notifyEmail: 'contact@recytech.me',
  smtpHost: '',
  smtpPort: 587,
  tls: 'STARTTLS',
  smtpUser: '',
}
function reservationExpiry(method, now = Date.now()) {
  if (method === 'cash') return undefined
  return (
    now +
    (method === 'transfer'
      ? shopPreferences.transferDays * 86400000
      : shopPreferences.onlineMinutes * 60000)
  )
}
function paymentRate(method) {
  return ['cash', 'bitcoin'].includes(method) ? shopPreferences[method + 'Rate'] : 0
}
function savingLabel(o) {
  return 'Remise de ' + (o.rate ?? 10).toLocaleString('fr-CH') + ' %'
}
