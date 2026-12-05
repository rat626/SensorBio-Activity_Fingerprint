# SensorBio-Activity_Fingerprint

Python pipeline for combining wearable activity, heart-rate variability, skin
temperature, and sleep metrics into participant-hour data, fitting individual
circadian rhythms, and visualizing the results with Mapper.

## Project layout

- `loader.py` — loads participant activity and sleep data and combines hourly
  metrics.
- `process_person.py` — combines activity, BBI, temperature, and sleep for one
  participant.
- `sensorbio-mapper/get_hourly_metrics.py` — hourly HR, RMSSD, and temperature
  processing.
- `sensorbio-mapper/circadian.py` — fits participant-specific circadian rhythms
  and adds body-clock features.
- `sensorbio-mapper/mapper.py` — filters and z-scores participant-hour rows,
  builds the Mapper graph, and writes visualizations.

## Setup

Use Python 3 and install the dependencies:

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

## Run the pipeline

Keep the participant data in a local JID folder; replace `/path/to/JID_folder`
with its local path:

```bash
python loader.py /path/to/JID_folder --combined --output combined_hourly_metrics.csv
python sensorbio-mapper/circadian.py combined_hourly_metrics.csv \
  --output hourly_with_clock.csv --fits circadian_fits.csv
python sensorbio-mapper/mapper.py hourly_with_clock.csv \
  --sleep-dir /path/to/JID_folder \
  --output-dir sensorbio-mapper/mapper_output
```

Mapper outputs include `mapper.html`, `mapper_graph.png`, and
`node_summary.csv` in the selected output directory.

## Data handling

Participant-level wearable and sleep data, source CSVs, and generated analysis
outputs are intentionally excluded from Git. Keep them local and do not add
them to the repository.
