import { describe, it, expect } from 'vitest';
import { numbersMissingFromQuote } from '../../../../lib/briefing/v2/numbers.js';

describe('numbersMissingFromQuote', () => {
  it.each([
    [
      'a tenfold slip',
      'Recovers the mean to 30 per cent.',
      'recovers it to within 3 per cent',
      '30 per cent',
    ],
    ['a shifted decimal', 'Finds z = 9.33.', 'a galaxy at $z = 9.23$', '9.33'],
    ['more digits than the quote', 'Reaches 94.31% accuracy.', 'reaches 94.3% accuracy', '94.31%'],
    ['a wrong range end', 'Covers z = 6–12.', 'covers $6 < z < 9$', '12'],
    ['a wrong power of ten', 'Needs 10^6 samples.', 'needs $10^{5}$ samples', '10^6'],
    ['a wrong scale', 'Trains on 1.2 billion tokens.', 'trains on 1.2 million tokens', '1.2'],
    [
      'a number for a quote without one',
      'Runs 40 times faster.',
      'runs much faster than MCMC',
      '40',
    ],
    ['a year the paper never names', 'Uses the 2019 release.', 'uses the public release', '2019'],
    ['a wrong shared power', 'Finds 1.2 × 10^9.', '$(1.2\\pm0.3)\\times10^{8}$', '1.2 × 10^9'],
    ['a wrong bare shared power', 'Finds 1.2 × 10^8.', '$1.2\\pm0.3\\times10^{9}$', '1.2 × 10^8'],
    ['a power read as ten', 'Needs 10 samples.', 'needs $\\sim10^{4}$ samples', '10'],
    ['a wrong uncertainty', 'Finds 0.31 ± 0.03.', 'finds 0.31(2)', '0.03'],
    ['a wrong lower error', 'Finds 62 (+4, −5).', 'finds $62^{+4}_{-3}$', '5'],
    ['a wrong prefix', 'Observes at 1.4 GHz.', 'observes at 1.4 MHz', '1.4'],
    ['a wrong length unit', 'Lies at 5 kpc.', 'lies at 5 pc', '5'],
    ['a wrong time unit', 'Runs for 5 hours.', 'runs for 5 days', '5'],
    ['a wrong count suffix', 'Trains a 7B model.', 'trains a 7M model', '7'],
    ['a wrong percentage', 'Falls by 5%.', 'falls by 0.05\\%', '5%'],
    ['a spelled-out value', 'Cuts cost by forty per cent.', 'cuts the cost by 4 per cent', 'forty'],
    ['a negative value for a positive one', 'The slope is −1.2.', 'a slope of 1.2', '-1.2'],
    ['a wrong sign in bold', 'The slope is **−1.2**.', 'a slope of 1.2', '-1.2'],
    ['a wrong sign in quotes', 'The slope is “−1.2”.', 'a slope of 1.2', '-1.2'],
    ['a wrong sign after ≲', 'The slope is ≲−1.2.', 'a slope of 1.2', '-1.2'],
    ['a plus for a minus', 'Finds [Fe/H] = +0.3.', 'at $\\mathrm{[Fe/H]}=-0.3$', '+0.3'],
    ['an equation without its minus', 'Finds w_0 = 0.8.', 'we find $w_0=-0.8$', '0.8'],
    ['a wrong number in a range with one power', 'Uses 3 to 5 × 10^3.', 'from 2,000 to 5,000', '3'],
    ['a wrong end of that range', 'Uses 2 to 5 × 10^3.', 'from 2,000 to 6,000', '5 × 10^3'],
    ['a wrong power in a list', 'Uses 30,000.', '1, 3 and 5 $\\times10^{3}$ mocks', '30,000'],
    ['a wrong number in a list', 'Uses 40,000.', '1, 3 and 5 $\\times10^{4}$ mocks', '40,000'],
    ['a power after a separate number', 'Uses 50,000.', 'values of 5, −3 × 10^4', '50,000'],
    ['a wrong range in per cent', 'Loses 4–10%.', 'a loss of 0.05 to 0.10', '4'],
    ['a range a tenfold off', 'Loses 5–10%.', 'a loss of 0.5 to 0.10', '5'],
    ['a fraction of a range in per cent', 'Loses 0.05%.', 'a loss of 5–10\\%', '0.05%'],
    ['a fraction in a range in per cent', 'Loses 0.05–10%.', 'a loss of 5–10\\%', '0.05'],
    ['a fraction before a percentage', 'Finds 0.0099, or 22%.', 'finds 0.99, or 22\\%', '0.0099'],
    ['a wrong spaced count', 'Fits 13,000 stars.', 'fits 12 000 stars', '13,000'],
    ['a spaced count in another unit', 'Lies at 12 000 pc.', 'lies at 12,000 kpc', '12000'],
  ])('reports %s', (_label, text, quote, raw) => {
    expect(numbersMissingFromQuote(text, quote, `Unrelated text. ${quote}`)).toEqual([raw]);
  });

  it.each([
    ['a rounded value', 'Improves accuracy by 94%.', 'improves accuracy by 94.3 per cent'],
    ['a rounded count', 'Releases 144,000 spectra.', 'a release of 144,111 infrared spectra'],
    ['an approximate value', 'Uses nearly 150,000 spectra.', 'a set of 144,111 spectra'],
    ['a scale word', 'Trains on 1.2 million tokens.', 'trains on 1,200,000 tokens'],
    ['a scale suffix', 'Trains on 144k spectra.', 'trains on 144,111 spectra'],
    ['a percentage for a fraction', 'Completeness is 95%.', 'the completeness is 0.95'],
    ['a percentage for a word', 'Removes 50 per cent of outliers.', 'removes half of the outliers'],
    ['a LaTeX redshift', 'Finds a bump at z ≈ 9.3.', 'a bump at $z \\simeq 9.33$'],
    ['a LaTeX uncertainty', 'Measures 3.2 (+0.4, −0.3).', 'we measure $3.2^{+0.4}_{-0.3}$'],
    ['a LaTeX thousands separator', 'Fits 12,000 stars.', 'fits $12\\,000$ stars'],
    ['scientific notation', 'Error falls to 3 × 10⁻⁴.', 'the error falls to $3\\times10^{-4}$'],
    ...[
      '$1.2^{+0.3}_{-0.2}\\times10^{9}$',
      '$(1.2\\pm0.3)\\times10^{9}$',
      '$1.2\\pm0.3\\times10^{9}$',
      '$1.2(3)\\times10^{9}$',
      '$1.2\n\\pm0.3\\times10^{9}$',
      '(1.2 +/- 0.3) x 10^9',
      '(1.2 ± 0.3)·10^9',
    ].map((m) => [`the shared power in ${m}`, 'Finds M = 1.2 × 10^9 (0.3 × 10⁹).', `M = ${m}`]),
    [
      'a power of the uncertainty alone',
      'Accuracy is 0.912 (± 0.002).',
      'accuracy of $0.912\\pm2\\times10^{-3}$',
    ],
    ['a shared power over a LaTeX range', 'Uses 30,000 to 50,000.', '$(3$--$5)\\times10^{4}$'],
    ['a power after a list', 'The slope is 0.3.', 'slopes of 0.3, −1.2 × 10^-3'],
    ['an ambiguous shared power', 'Finds 1.2 ± 0.3 × 10^9.', '$(1.2\\pm0.3)\\times10^{9}$'],
    ['a bracketed uncertainty', 'Finds 0.31 ± 0.02.', 'finds $0.31(2)$'],
    ['an integer lower error', 'Finds 62 (+4, −3).', 'finds $62^{+4}_{-3}$'],
    ['a power after a command', 'Needs 10,000 samples.', 'needs $\\gtrsim10^{4}$ samples'],
    ['a power of ten', 'Halos above 10^14 solar masses.', 'haloes with $\\log M > 14$'],
    ['a range', 'Covers redshifts 6 to 9.', 'covers $6 < z < 9$'],
    ['a wavelength', 'Uses O I 1302.1685 Å.', 'the O\\,I line at 1302.1685 \\AA'],
    ['a frequency in another unit', 'Observes at 1.4 GHz.', 'observed at 1400 MHz'],
    ['a unit on the end of a list', 'Observes at 1.4 GHz.', 'observed at 1.4, 3 and 5 GHz'],
    ['a LaTeX micron', 'Observes at 4.4 μm.', 'observed at $4.4\\,\\mu\\mathrm{m}$'],
    ['nanometres for Å', 'Uses the 656.3 nm line.', 'uses the 6563 \\AA\\ line'],
    ['arcseconds for mas', 'Resolves 0.05 arcsec.', 'resolves 50 mas'],
    ['days for hours', 'Trains for 3 days.', 'trains for 72 hours'],
    ['billion years for Gyr', 'Lasts 13.8 billion years.', 'lasts 13.8 Gyr'],
    ['a suffix for a scale word', 'Trains a 7B model.', 'trains a 7 billion parameter model'],
    ['a fraction', 'Covers 1/3 of the sky.', 'covers one third of the sky'],
    ['two counts with a slash', 'Wins 6/8 tasks.', 'wins six of eight tasks'],
    ['a digit for a word', 'Wins on 6 of 8 benchmarks.', 'wins on six of the eight benchmarks'],
    ['a compound word', 'Uses 120 mocks.', 'uses one hundred and twenty mocks'],
    ['a factor', 'Runs 40× faster.', 'a fortyfold speedup'],
    ['a doubling', 'Speeds up sampling by a factor of 2.', 'sampling is twice as fast'],
    ['a two-digit word', 'Forty mocks agree.', 'all 40 mocks agree'],
    [
      'names and indices',
      'GPT-4, DR2, H0, $\\sigma_8$, χ², 3D maps and the 21 cm line agree.',
      'all of the probes agree',
    ],
    ['units with exponents', 'Reports the flux in cm⁻² s⁻¹.', 'reports the flux'],
    ['small number words', 'One of two datasets agrees.', 'a dataset agrees'],
    ['a cited paper', 'Agrees with 2612.00001.', 'agrees with earlier work'],
    ['a minus sign', 'The slope is −1.2.', 'a slope of $-1.2$'],
    ['a minus set apart', 'The slope is −1.2.', 'a slope of $-$ 1.2'],
    ['a minus written as a dash', 'The slope is −1.2.', 'a slope of –1.2'],
    ['a minus for a word', 'Changes the error by −1.2.', 'the error falls by 1.2'],
    ['a minus for "negative"', 'Lies at −1.2.', 'a negative offset of 1.2'],
    ['a minus for a symmetric error', 'Finds 3.2 (+0.3, −0.3).', 'we find 3.2 ± 0.3'],
    ['a minus by convention', 'The slope is −2.35.', 'a power law with index 2.35'],
    ['a symmetric interval', 'Covers −5 to 5 deg.', 'within 5 deg of the plane'],
    ['a signed exponent', 'Scales as $E^{-2.7}$.', 'with a slope of 2.7'],
    ['a magnitude', 'The error falls by 1.2.', 'the error changes by $-1.2$'],
    ['a magnitude in an equation', 'Falls by Δ = 1.2.', 'we find Δ = −1.2'],
    ['a plus sign the quote leaves out', 'Gains +1.2 points.', 'gains 1.2 points'],
    ['a hyphen in a range', 'Covers 6-9.', 'covers 6 to 9'],
    ['a range with two units', 'Covers 0.5 keV–10 keV.', 'between 0.5 and 10 keV'],
    ['a range of counts', 'Uses 7B–70B models.', 'from 7B to 70B parameters'],
    ['a range in degrees', 'Covers 5°–10°.', 'within 5 to 10 degrees of the plane'],
    ['a range in solar masses', 'Covers 0.1 M☉–10 M☉.', 'from 0.1 to 10 solar masses'],
    ['a range in Earth radii', 'Planets of 1 R⊕–4 R⊕.', 'radii of 1 to 4 Earth radii'],
    ['a range with straight quotes', 'Covers 5"–10".', 'from 5 to 10 arcsec'],
    ['a range with one end in bold', 'Covers **5**–10 keV.', 'from 5 to 10 keV'],
    ['a range in euros', 'Costs 5€–10€.', 'from 5 to 10 euros'],
    ['a minus for a volume that contracts', 'Changes by −3%.', 'the cell contracts by 3%'],
    ['a range in arcseconds', 'Covers 5″–10″.', 'from 5 to 10 arcsec'],
    ['a range of factors', 'Gains 2×–5×.', 'a gain of $2\\times$ to $5\\times$'],
    [
      'a minus for "underestimates"',
      'Has a bias of −0.5 dex.',
      'underestimates the mass by 0.5 dex',
    ],
    ['a list with one power', 'Uses 10,000, 30,000 or 50,000.', '1, 3 and 5 $\\times10^{4}$ mocks'],
    ['a range with one power', 'Uses 2 to 5 × 10^3.', 'uses 2,000 to 5,000 mocks'],
    ['a bracketed range with one power', 'Uses 2,000 to 5,000.', '(2 to 5) × 10^3 mocks'],
    ['a year before a power', 'Fits 5 × 10^4 stars.', 'Between 2018 and 5 × 10^4 stars'],
    ['a power on the last number alone', 'Uses 2 and 5,000.', 'uses 2 and 5 × 10^3'],
    ['a spaced count', 'Fits 12,000 stars.', 'fits 12 000 stars'],
    ['a count spaced in the sentence', 'Fits 12 000 stars.', 'fits 12,034 stars'],
    ['two numbers side by side', 'Uses 144 spectra.', 'in Table 3 144 spectra'],
    ['a range in per cent', 'Loses 5–10%.', 'a loss of 0.05 to 0.10'],
    ['a worded range in per cent', 'Loses 5 to 10 per cent.', 'a loss of 0.05–0.1'],
    ['fractions for a range in per cent', 'Loses 0.05 to 0.10.', 'a loss of 5–10\\%'],
    ['a fraction beside a percentage', 'Reaches 30%.', 'reaches 0.3 and 5\\%'],
  ])('accepts %s', (_label, text, quote) => {
    expect(numbersMissingFromQuote(text, quote)).toEqual([]);
  });

  it('accepts a named release and a year that the paper itself gives', () => {
    const paper = 'We compare with Planck 2018 and with Abell 2744, first observed in 2014.';
    const text = 'Agrees with Planck 2018 for Abell 2744, observed since 2014.';
    expect(numbersMissingFromQuote(text, 'we find agreement', paper)).toEqual([]);
    expect(numbersMissingFromQuote('Fits Abell 1689.', 'we find agreement', paper)).toEqual([
      '1689',
    ]);
  });

  it.each([
    ['PSR J1713+0747', 'PSR J1713$+$0747', 'PSR J1713+0748'],
    ['J0437−4715', 'J0437$-$4715', 'J0437+4715'],
    ['B1937+21', 'B1937+21', 'B1937+22'],
    ['3C 273', '3C~273', '3C 279'],
    ['47 Tuc', '47 Tucanae', '51 Tuc'],
    ['51 Peg', '51 Peg b', '52 Peg'],
    ['Llama 3.1 70B', 'Llama-3.1-70B-Instruct', 'Llama 3.1 8B'],
    ['Qwen2.5-7B', 'Qwen2.5-7B', 'Qwen2.5-9B'],
  ])('accepts %s from a paper with %s, and reports %s', (name, inPaper, wrong) => {
    const missing = (n) => numbersMissingFromQuote(`Fits ${n}.`, 'we fit it', `Fits ${inPaper}.`);
    expect(missing(name)).toEqual([]);
    expect(missing(wrong)).toHaveLength(1);
  });

  it('still wants a count from the quote when the paper has it elsewhere', () => {
    const paper = 'We use 40 GPUs and 144K spectra.';
    expect(numbersMissingFromQuote('Uses 40 GPUs.', 'uses many GPUs', paper)).toEqual(['40']);
    expect(numbersMissingFromQuote('Fits 144K spectra.', 'fits all', paper)).toEqual(['144']);
  });
});
