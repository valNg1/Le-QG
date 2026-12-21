# Énergie estimée et zone personnelle
1. Add a pure calculation from the saved grams of protein, digestible carbs, fat and fibre, using EU conversion factors 4/4/9/2. Test the reference example, explicit zero, partial logging, and ordered manual ranges.
2. Save an optional goal label, reference weight and lower/upper kcal bounds in personal Firestore data; include the preference in private-data export/deletion via existing nutrition refs. No schema migration, recommendations, weight-based calculation or changes to the Nutrition score.
3. Show estimated energy and the entered zone above the chart on mobile. Show partial data status and no zone classification for partial data. For past dates show energy only, without retrospectively applying the current zone.
4. Verify persistence, no cross-account exposure, mobile display and existing photo workflow. Release with cache version bump after tests.
