const hazard = /摔倒|跌倒|窒息|噎住|起火|着火|火灾|昏迷|失去意识|呼吸困难|叫不醒|喘不上气|燃气味|煤气味|燃气泄漏|电(?:箱|柜|线|器).{0,8}冒烟|嘴角(?:歪|歪斜).{0,20}(?:说话|吐字).{0,8}不清/;
const training = /^(?:如果|假如|假设|例如|比如|出题|培训题)|模拟演练|情景演练|案例分析|考试题|预案怎么写|如何预防|有哪些征兆/;
const live = /刚刚|刚才|现在|正在|突然|眼前|马上/;
const gas = /燃气味|煤气味|燃气泄漏/;
const electrical = /电(?:箱|柜|线|器).{0,8}冒烟/;
const seriousMedical = /窒息|噎住|昏迷|失去意识|呼吸困难|叫不醒|喘不上气|嘴角(?:歪|歪斜)/;

export function emergencyResponse(question) {
  const text = question.normalize('NFKC').trim();
  if (training.test(text)) return null;
  const matches = text.split(/[。！？!?；;，,]/).flatMap((part, index, parts) => {
    const adjacent = part + (parts[index + 1] || '');
    if (!live.test(adjacent) && !/怎么办|怎么处理|闻到|叫不醒|喘不上气|冒烟|要不要|快来/.test(adjacent)) return [];
    return [...adjacent.matchAll(new RegExp(hazard.source,'g'))].filter(match=>{
      if (match.index>=part.length) return false;
      const before=adjacent.slice(0,match.index);
      return !/(?:没有|并非|并未|未见|未发生|没发生|没|无)(?:发现|出现|发生|明显)?$/.test(before);
    }).map(match=>match[0]);
  });
  if (!matches.length) return null;
  const messages=[];
  if (matches.some(value=>gas.test(value))) messages.push('疑似燃气泄漏。立即远离泄漏区域，勿点火或操作电器。到室外安全地点联系燃气抢险，发生险情时拨打 119。');
  if (matches.some(value=>electrical.test(value))) messages.push('电气设备冒烟。停止使用，勿触碰或重启设备，组织人员远离危险区域。起火或有蔓延危险时立即拨打 119。');
  if (matches.some(value=>/起火|着火|火灾/.test(value))) messages.push('发生火情。立即拨打 119，按机构消防预案组织人员疏散。');
  if (matches.some(value=>seriousMedical.test(value))) messages.push('疑似急症。立即拨打 120，同时呼叫现场医护，按急救调度指导处置。');
  if (!messages.length) messages.push('立即呼叫现场医护评估。出现意识异常、呼吸异常或严重受伤时，立即拨打 120。');
  return messages.join('\n')+'\n同步通知当班负责人。';
}
