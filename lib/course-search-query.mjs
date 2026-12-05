/** @param {string} value */
export function normalizeCourseSearch(value) {
  return value.normalize("NFKC").toLowerCase().replace(/\s+/gu, " ").trim();
}

const requestStarts = [
  /^(?:請問|(?:請(?:幫我)?|幫我|可以(?:幫我)?|能(?:不能|否)(?:幫我)?)(?:推薦|搜尋|查詢|找)|有沒有|有(?:哪些|什麼)|哪裡有)/u,
  /^(?:我(?:們)?\s*)?(?:想(?:要|先)?|希望(?:可以|能)?|打算|準備)\s*(?:先|跨校)?\s*(?:學習|學|修習|選修|修|讀|上|找|搜尋|查詢|了解|認識|接觸|練習)/u,
  /^(?:i(?:\s+would|'d)\s+like\s+to|i\s+want\s+to|i(?:\s+am|'m)\s+looking\s+for|(?:could|can|would)\s+you(?:\s+help\s+me)?\s+(?:recommend|find)|please\s+(?:recommend|find))\b\s*(?:(?:learn|study|take|find|try)\b\s*)?/u,
];
const countPrefix = /^(?:一|1)\s*[門堂]\s*/u;
const requestEnd = /(?:的(?:相關)?課(?:程)?|相關(?:的課(?:程)?)?|(?:這|那)[門堂]課(?:程)?)$/u;

/** @param {string} value */
export function courseSearchSubject(value) {
  let subject = normalizeCourseSearch(value).replace(/[?!。]+$/u, "").trim();
  const beforeRequest = subject;
  for (let prefix = requestStarts.find((pattern) => pattern.test(subject)); prefix;
    prefix = requestStarts.find((pattern) => pattern.test(subject))) {
    subject = subject.replace(prefix, "").replace(/^[\s,:、，：]+/u, "").replace(countPrefix, "").trim();
  }
  if (subject !== beforeRequest) {
    subject = subject.replace(/(?:可以嗎|好嗎|嗎|呢|\s+classes?|\s+courses?)$/u, "").trim();
  }
  return subject.replace(requestEnd, "").replace(/^[「『“"'](.+)[」』”"']$/u, "$1").trim();
}
