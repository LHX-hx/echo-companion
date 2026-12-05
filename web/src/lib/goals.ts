// 目标 → 场景 id 映射（前端版，与 server/src/scenarios.js 的 GOAL_SCENARIOS 保持同步）。
// 只用于 Onboarding 页展示「你有几个专属场景」，真正的排序在后端做。

export const GOAL_SCENARIOS: Record<string, string[]> = {
  cet46: ['interview', 'smalltalk', 'meeting', 'presentation-qa', 'coffee-chat', 'asking-extension', 'giving-feedback', 'job-fair', 'performance-review'],
  kaoyan: ['presentation-qa', 'debate-opinion', 'asking-extension', 'interview', 'meeting', 'library', 'giving-feedback'],
  zhuanshengben: ['job-fair', 'interview', 'coffee-chat', 'smalltalk', 'meeting', 'asking-extension', 'library'],
  travel: ['asking-directions', 'hotel-checkin', 'restaurant', 'flight-rebooking', 'lost-luggage', 'airport-security', 'boarding-gate', 'attractions', 'shopping', 'taxi', 'train-ticket', 'car-rental', 'booking-hotel-by-phone', 'emergency-help', 'visa-interview', 'posting-parcel'],
  work: ['interview', 'meeting', 'phone-call', 'salary-talk', 'presentation-qa', 'client-call', 'giving-feedback', 'asking-extension', 'performance-review', 'coffee-chat', 'smalltalk', 'job-shadow'],
  daily: ['making-friends', 'making-plans', 'smalltalk-weather', 'cafe', 'cooking-together', 'shopping', 'doctor', 'doctor-pharmacy', 'dentist', 'gym-signup', 'sports-club', 'apologizing', 'complaining', 'asking-for-help', 'neighbour-problem', 'housemate', 'lost-phone', 'ordering-delivery', 'parent-meeting', 'vet', 'kids-school', 'hairdresser', 'bank'],
}
