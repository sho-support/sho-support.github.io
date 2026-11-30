const calendarDate = /^\d{4}-\d{2}-\d{2}$/;
const cleanReference = /^[^\u0000-\u001f\u007f]{8,240}$/;

export const ELECTRONIC_NOTICE_METHOD = '公式LINEで届く専用リンクから受領・承諾通知書をUTF-8のテキストファイルで保存し、印刷できる方法';

export function readPrepaidInput(body, now = new Date()) {
  const receivedOn = String(body.received_on ?? '').trim();
  const parsed = new Date(receivedOn + 'T00:00:00Z');
  const today = new Date(+now + 9 * 36e5).toISOString().slice(0, 10);
  if (!calendarDate.test(receivedOn) || !Number.isFinite(+parsed) ||
      parsed.toISOString().slice(0, 10) !== receivedOn || receivedOn > today) {
    throw Error('実際に入金された日付を日本時間で入力してください。');
  }
  const receivedAmount = Number(body.received_amount);
  if (!Number.isSafeInteger(receivedAmount) || receivedAmount < 1 || receivedAmount > 3_000_000) {
    throw Error('実際に受領した金額を円単位で入力してください。');
  }
  const method = body.notice_method;
  if (method !== 'paper' && method !== 'line_download') throw Error('通知書の交付方法を選んでください。');
  const consentReference = method === 'line_download' ? String(body.notice_consent_reference ?? '').trim() : '';
  if (method === 'line_download' && !cleanReference.test(consentReference)) {
    throw Error('電子交付の種類・内容を提示し、別途同意を受けたLINE返信の日時を記録してください。');
  }
  return { receivedOn, receivedAmount, method, consentReference };
}

const planNames = {
  one: '1ページ完結サイト',
  semi: 'セミオーダーサイト',
  full: 'フルオーダーサイト',
};

export function renderPrepaidNotice(order) {
  const quote = order?.selections?.commercial_quote?.snapshot;
  const paid = order?.selections?.prepaid_notice;
  if (!quote || !paid) return null;
  const content = [
    'SHO WEB SUPPORT 前払金の受領・受注承諾通知書',
    '注文ID　' + order.order_code,
    '見積りID　' + quote.quote_id,
    '受注を承諾します。受領した前払金は以下のとおりです。',
    '受領日（日本時間）　' + paid.received_on,
    '今回の受領額・受領済みの合計　' + Number(paid.received_amount_jpy).toLocaleString('ja-JP') + '円（税込）',
    '役務の種類・数量　' + planNames[quote.plan] + ' 1サイト',
    '制作範囲　' + quote.delivery_terms,
    '納品期限　' + (quote.delivery_window || quote.delivery_terms),
    '正式公開URL　' + quote.public_url,
    '事業者・連絡先　' + quote.policy.terms.provider,
  ].join('\n');
  return { method: paid.method, content };
}

export function paidIntakeMessage(siteId, url, notice) {
  const lines = ['ご入金を確認し、制作のご依頼を承諾しました。', 'SITE ID：' + siteId];
  if (notice?.method === 'line_download') {
    lines.push('以下の専用ページで受領・承諾通知書を保存・印刷できます。');
  } else if (notice?.method === 'paper') {
    lines.push('受領・承諾通知書は書面でお届けします。');
  }
  lines.push('制作内容・写真は、こちらからご入力ください。', url);
  return lines.join('\n');
}
