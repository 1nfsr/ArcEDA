"""Original public-domain/standard SPICE models for ArcEDA built-in library."""

from __future__ import annotations

BUILTIN_SPICE_MODELS: dict[str, str] = {
    "1N4148": (".model 1N4148 D(IS=2.52n RS=0.568 N=1.752 CJO=4p M=0.4 TT=20n BV=100 IBV=100u)"),
    "2N2222": (
        ".model 2N2222 NPN("
        "IS=14.34f XTI=3 EG=1.11 VAF=74.03 BF=255.9 NE=1.307 ISE=14.34f "
        "IKF=0.2847 XTB=1.5 BR=6.092 NC=2 ISC=0 IKR=0 RC=1 CJC=7.306p "
        "MJC=0.3416 VJC=0.75 FC=0.5 CJE=22.01p MJE=0.377 VJE=0.75 "
        "TR=46.91n TF=411.1p ITF=0.6 VTF=1.7 XTF=3 RB=10)"
    ),
    "2N2907": (
        ".model 2N2907 PNP("
        "IS=650.6e-18 XTI=3 EG=1.11 VAF=115.7 BF=231.7 NE=1.829 ISE=54.81f "
        "IKF=1.079 XTB=1.5 BR=3.563 NC=2 ISC=0 IKR=0 RC=0.715 CJC=14.76p "
        "MJC=0.5383 VJC=0.75 FC=0.5 CJE=19.82p MJE=0.3357 VJE=0.75 "
        "TR=111.3n TF=603.7p ITF=0.65 VTF=5 XTF=1.7 RB=10)"
    ),
    "NMOS_STD": (".model NMOS_STD NMOS(LEVEL=1 VTO=1.5 KP=0.1 LAMBDA=0.02)"),
    # 3-terminal ideal op-amp macromodel: pins IN+ IN- OUT
    # High DC open-loop gain (1e5), dominant pole at ~10 Hz (GBW ~1 MHz), 50 ohm output impedance
    "IDEAL_OPAMP": "\n".join(
        [
            ".subckt IDEAL_OPAMP inp inm out",
            "Rin inp inm 10Meg",
            "G1 0 n1 inp inm 1m",
            "R1 n1 0 100Meg",
            "C1 n1 0 159p",
            "Eout n2 0 n1 0 1",
            "Rout n2 out 50",
            ".ends IDEAL_OPAMP",
        ]
    ),
}
