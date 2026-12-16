import { site } from '../data/site';
import type { Locale } from './locales';

export const whatsAppContactMessages: Record<Locale, string> = {
  ru: 'Здравствуйте Тейфик, пишу вам с вашего сайта.',
  en: 'Hello Teyfik, I am contacting you through your website.',
  tr: 'Merhaba Teyfik Bey, web siteniz üzerinden iletişime geçiyorum.',
  sq: 'Përshëndetje Teyfik, po ju kontaktoj përmes faqes suaj.',
  mk: 'Здраво Тејфик, ве контактирам преку вашата веб-страница.',
  sr: 'Zdravo Teyfik, kontaktiram vas putem vašeg sajta.',
  fa: 'سلام آقای تیفیک، از طریق وب‌سایت شما تماس می‌گیرم.',
  zh: '您好 Teyfik，我通过您的个人网站与您联系。',
  vi: 'Xin chào Teyfik, tôi liên hệ với bạn qua website của bạn.',
};

const websiteHost = new URL(site.origin).hostname;

// Keep the existing draft as-is so its translated prompts and editable fields stay intact.
export function withWhatsAppSource(message: string): string {
  return message.toLowerCase().includes(websiteHost) ? message : `${websiteHost}\n\n${message}`;
}
