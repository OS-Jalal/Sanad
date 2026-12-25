/** The demo runs the real server code inside the page. Documents stay in this tab. */
import * as pdf from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { Model } from '../../core/answer.ts';
import { parseFile } from '../../core/parse.ts';
import { pdfPages } from '../../core/pdf.ts';
import { SAMPLES } from '../../core/samples.ts';
import { makeApp } from '../../server/app.ts';
import { MemoryStore, PUBLIC } from '../../server/store.ts';
import { QUESTIONS } from './questions.ts';

pdf.GlobalWorkerOptions.workerSrc = workerUrl;

/** Written beforehand for the sample questions. The quotes still go through the real check. */
const REPLIES: [text: string, quote: string][][] = [
  [['در هر سال ۲۶ روز کاری مرخصی با حقوق دارید.', 'کارمند در هر سال ۲۶ روز کاری مرخصی با حقوق دارد'], ['برای مرخصی بیش از سه روز، ۷ روز زودتر درخواست بدهید.', 'درخواست مرخصی بیش از سه روز باید دست‌کم ۷ روز زودتر ثبت شود']],
  [['در نسخه‌ی اول، بعد از ۱۰ روز تأخیر جریمه حساب می‌شود.', 'اگر پرداخت بیش از ۱۰ روز عقب بیفتد'], ['در نسخه‌ی دوم این مهلت ۷ روز است.', 'اگر پرداخت بیش از ۷ روز عقب بیفتد'], ['جریمه برای هر روز نیم درصد اجاره‌بهای همان ماه است.', 'برای هر روز تأخیر ۰.۵ درصد اجاره‌بهای همان ماه به عنوان جریمه افزوده می‌شود']],
  [['گم شدن دستگاه را ظرف ۲ ساعت به واحد فناوری خبر دهید.', 'گم شدن دستگاه باید ظرف ۲ ساعت به واحد فناوری گزارش شود']],
];
const model: Model = {
  name: 'demo',
  async complete(_system, user) {
    const reply = REPLIES[QUESTIONS.findIndex((q) => user.endsWith(q))];
    if (!reply) throw new Error('not a sample question');
    return JSON.stringify({ statements: reply.map(([text, quote]) => ({ text, quotes: [{ passage: 1, quote }] })) });
  },
};

const store = new MemoryStore();
SAMPLES.forEach(({ name, text }, i) => {
  const file = new TextEncoder().encode(text);
  store.addDocument({ id: `sample-${i}`, name, size: file.length, added: Date.now() - (SAMPLES.length - i) * 86_400_000, by: 'نمونه', pages: text.split('\f'), folder: PUBLIC.id, tags: [], hash: '', ocr: false }, file);
});
const app = makeApp({
  store, model, origin: location.origin, visitor: { id: 1, name: 'مهمان', password: '', role: 'editor', active: true },
  parse: (name, bytes) => parseFile(name, bytes, (data) => pdfPages(pdf.getDocument, data)),
  checkPassword: async () => false,
});
export const send = async (path: string, init: RequestInit) => app.request(path, init);
