<!-- impeccable:product-schema 1 -->
# Lottery Defense

## Platform
web

## Users
Players in Simple mode need a quick estimate of how their army compares with a wave. Advanced players want to inspect and change the assumptions behind that estimate.

## Product Purpose
Help players choose units, equipment and upgrades for a target difficulty and wave.

## Positioning
The calculator combines map-specific combat rules and SC2 fixed-point operations with round-wide estimates of splash, critical hits and ability use.

## Operating Context
Open Main first. Set progression and wave, check creep stats and build costs, then edit the roster and equipment. Each calculator page has a direct URL. Players can switch views without rebuilding the army.

## Capabilities and Constraints
The React and Vite site stores builds locally with preset import and export. Keep the version selector and guides. EUNA has calculator data. KR is unavailable. Preserve per-hit fixed math and distinguish incoming averages from deadlines.

## Evidence on Hand
The roster and wave tables live in src/data/euna/calculator. Calculator tests and local SC2 measurements support the estimates.

## Product Principles
- Use automatic splash and SP optimization in Simple. Keep spell choices in both modes and detailed overrides in Advanced.
- Preserve overrides without applying hidden choices in Simple.
- Show the wave comparison while players edit.
- Put details behind short labels and optional explanations.
