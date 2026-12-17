export function computeAnimalLifecycle(animal, settings = {
  weaningDays: 90,
  heiferStartDays: 180,
  breedingReadyDays: 420 // ~14 months
}) {
  const now = new Date();
  const dob = new Date(animal.dob);
  const ageInDays = Math.max(0, Math.floor((now - dob) / (1000 * 60 * 60 * 24)));

  // Format human-readable age
  const years = Math.floor(ageInDays / 365);
  const months = Math.floor((ageInDays % 365) / 30);
  const ageLabel = years > 0 
    ? `${years}y ${months}m (${ageInDays}d)` 
    : `${months}m ${ageInDays % 30}d (${ageInDays}d)`;

  // Determine exact lifeStage
  let lifeStage = animal.lifeStage;

  if (animal.sex === 'FEMALE') {
    if (animal.parity >= 1 || animal.hasCalved) {
      lifeStage = 'COW';
    } else if (ageInDays >= settings.heiferStartDays) {
      lifeStage = 'HEIFER';
    } else {
      lifeStage = 'CALF';
    }
  } else {
    lifeStage = ageInDays >= settings.heiferStartDays ? 'BULL_YOUNGSTOCK' : 'CALF';
  }

  const isBreedingReady = lifeStage === 'HEIFER' && ageInDays >= settings.breedingReadyDays && !animal.isPregnant;

  return {
    ageInDays,
    ageLabel,
    lifeStage,
    isBreedingReady
  };
}
