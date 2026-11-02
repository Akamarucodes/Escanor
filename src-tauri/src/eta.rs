// Time estimate for a running REA analysis (pure logic, no I/O). Tests first.

#[cfg(test)]
mod tests {
    use super::*;

    fn run(ms: u64, files: u64) -> PastRun {
        PastRun { duration_ms: ms, relevant_files: files }
    }

    #[test]
    fn with_no_past_runs_there_is_no_estimate() {
        assert_eq!(estimate(&[], Some(100), 5_000), None);
    }

    #[test]
    fn past_runs_without_a_file_count_give_a_time_based_estimate() {
        let e = estimate(&[run(60_000, 10), run(120_000, 20)], None, 30_000).unwrap();
        assert_eq!(e.total_ms, 90_000);
        assert_eq!(e.remaining_ms, 60_000);
        assert_eq!(e.basis, Basis::AverageOfPastRuns);
    }

    #[test]
    fn with_a_file_count_the_estimate_scales_by_files() {
        // 60 s for 10 files = 6 s per file; 40 files = 240 s total
        let e = estimate(&[run(60_000, 10)], Some(40), 60_000).unwrap();
        assert_eq!(e.total_ms, 240_000);
        assert_eq!(e.remaining_ms, 180_000);
        assert_eq!(e.basis, Basis::ScaledByFiles);
    }

    #[test]
    fn the_median_is_used_so_one_slow_run_does_not_dominate() {
        let runs = [run(60_000, 10), run(65_000, 10), run(900_000, 10)];
        let e = estimate(&runs, Some(10), 0).unwrap();
        assert_eq!(e.total_ms, 65_000);
    }

    #[test]
    fn remaining_never_goes_below_zero_when_the_run_is_past_its_estimate() {
        let e = estimate(&[run(60_000, 10)], Some(10), 90_000).unwrap();
        assert_eq!(e.remaining_ms, 0);
        assert!(e.overdue);
    }

    #[test]
    fn a_run_within_its_estimate_is_not_overdue() {
        let e = estimate(&[run(60_000, 10)], Some(10), 10_000).unwrap();
        assert!(!e.overdue);
    }

    #[test]
    fn runs_with_zero_files_or_zero_duration_are_ignored() {
        assert_eq!(estimate(&[run(0, 10), run(60_000, 0)], Some(10), 0), None);
    }

    #[test]
    fn the_label_says_about_and_rounds_to_minutes() {
        assert_eq!(remaining_label(Estimate { total_ms: 0, remaining_ms: 150_000, overdue: false, basis: Basis::AverageOfPastRuns }), "about 3 min left");
        assert_eq!(remaining_label(Estimate { total_ms: 0, remaining_ms: 40_000, overdue: false, basis: Basis::AverageOfPastRuns }), "under a minute left");
    }

    #[test]
    fn an_overdue_run_says_it_is_taking_longer() {
        assert_eq!(remaining_label(Estimate { total_ms: 0, remaining_ms: 0, overdue: true, basis: Basis::ScaledByFiles }), "taking longer than usual");
    }
}
