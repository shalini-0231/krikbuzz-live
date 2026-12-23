export function getBallPillClass(outcomeLabel, isWicket, extraType) {
  if (isWicket || outcomeLabel === 'W') return 'wicket';
  if (
    extraType === 'wide' ||
    extraType === 'noball' ||
    String(outcomeLabel).startsWith('WD') ||
    String(outcomeLabel).startsWith('NB')
  ) {
    return 'extra';
  }
  if (outcomeLabel === '6') return 'six';
  if (outcomeLabel === '4') return 'four';
  if (outcomeLabel !== '0') return 'run';
  return '';
}

