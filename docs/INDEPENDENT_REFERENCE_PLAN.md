# Independent reference: what remains open

**Status: NOT_TESTED / HOLD for real-specimen accuracy.** No domain expert has
frozen a protocol or tolerance for this project, and no authorised real sample
with an independently measured reference suitable for a current workbench
measurement has been verified for this evaluation. Do not infer accuracy,
uncertainty or real-material identification from a successful smoke test.

The [BBBC024 dataset](https://bbbc.broadinstitute.org/BBBC024) is a useful
public **synthetic** candidate: its images and masks are under CC BY 3.0 and
its authors specify 20 nuclei per image. Its simulator-derived masks are
external to this workbench, but are not independent experimental measurements.
The current annotation tools are not automatic segmentation; a counting
validation would need a separately qualified detector or a specified human
measurement protocol. BBBC024 is not a suitable FFT lattice ground truth.

Before running a real-specimen acceptance study, identify a legally usable
sample and independent reference for one supported measurement, and record the
source, licence, dataset version, hashes, calibration and pairing rules. A
named, qualified domain expert must freeze the primary metric, acceptable
error, failure/abstention categories and uncertainty procedure **before** seeing
the workbench results. Report every case and exclusions, errors and failures,
and uncertainty against that fixed protocol. If any of these prerequisites are
missing, report the missing item as HOLD/NOT_TESTED rather than assigning an
acceptance result or choosing a tolerance after seeing the output.
