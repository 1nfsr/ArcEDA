"""Original public-domain/standard SPICE models and macromodels for ArcEDA built-in library."""

from __future__ import annotations

BUILTIN_SPICE_MODELS: dict[str, str] = {
    "1N4148": ".model 1N4148 D(IS=2.52n RS=0.568 N=1.752 CJO=4p M=0.4 TT=20n BV=100 IBV=100u)",
    "1N5819": ".model 1N5819 D(IS=31.7u RS=0.05 N=1.18 CJO=110p M=0.35 BV=40 IBV=1m)",
    "BZX84C5V1": ".model BZX84C5V1 D(IS=1n RS=0.8 N=1.5 CJO=30p BV=5.1 IBV=5m)",
    "LED_RED": ".model LED_RED D(IS=1e-18 RS=1.5 N=2.0 CJO=15p BV=5 IBV=10u)",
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
    "NMOS_STD": ".model NMOS_STD NMOS(LEVEL=1 VTO=1.5 KP=0.1 LAMBDA=0.02)",
    "PMOS_STD": ".model PMOS_STD PMOS(LEVEL=1 VTO=-1.5 KP=0.08 LAMBDA=0.02)",
    "SW_STD": ".model SW_STD SW(VT=2.5 VH=0.2 RON=0.1 ROFF=10Meg)",
    # 3-terminal Potentiometer macromodel: pins A(1) Wiper(2) B(3)
    "POT_STD": "\n".join(
        [
            ".subckt POT_STD a w b params: Rtotal=10k wiper=0.5",
            "Rtop a w {Rtotal * max(0.001, min(0.999, 1 - wiper))}",
            "Rbot w b {Rtotal * max(0.001, min(0.999, wiper))}",
            ".ends POT_STD",
        ]
    ),
    # 3-terminal ideal op-amp macromodel: pins IN+ IN- OUT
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
    # 5-terminal rail-limited op-amp macromodel: pins IN+ IN- V+ V- OUT
    "RAIL_OPAMP": "\n".join(
        [
            ".subckt RAIL_OPAMP inp inm vpos vneg out",
            "Rin inp inm 10Meg",
            "Rq vpos vneg 10k",
            "G1 0 n1 inp inm 1m",
            "R1 n1 0 100Meg",
            "C1 n1 0 159p",
            "Dhi n1 vpos DCLAMP",
            "Dlo vneg n1 DCLAMP",
            ".model DCLAMP D(IS=1e-12 N=0.1)",
            "Eout n2 0 n1 0 1",
            "Rout n2 out 50",
            ".ends RAIL_OPAMP",
        ]
    ),
    # 3-terminal 5V linear regulator behavioral macromodel: pins IN GND OUT
    "LM7805_MACRO": "\n".join(
        [
            ".subckt LM7805_MACRO vin gnd vout",
            "Rbias vin gnd 2k",
            "Breg nreg gnd V = max(0, min(5.0, V(vin, gnd) - 1.5))",
            "Rout nreg vout 0.05",
            ".ends LM7805_MACRO",
        ]
    ),
    # 3-terminal 3.3V LDO behavioral macromodel: pins IN GND OUT
    "LDO_3V3_MACRO": "\n".join(
        [
            ".subckt LDO_3V3_MACRO vin gnd vout",
            "Rbias vin gnd 5k",
            "Breg nreg gnd V = max(0, min(3.3, V(vin, gnd) - 1.1))",
            "Rout nreg vout 0.05",
            ".ends LDO_3V3_MACRO",
        ]
    ),
    # Generic 5-pin open-collector comparator: pins IN+ IN- V+ V- OUT
    # (needs external pull-up on OUT)
    "COMP_OC": "\n".join(
        [
            ".subckt COMP_OC inp inm vpos vneg out",
            "Rin inp inm 10Meg",
            "Rq vpos vneg 20k",
            "S1 out vneg inm inp SW_COMP",
            ".model SW_COMP SW(VT=0 VH=0.002 RON=10 ROFF=10Meg)",
            ".ends COMP_OC",
        ]
    ),
    # Generic SPDT electromechanical relay: pins COIL+ COIL- COM NO NC
    # (5V coil ~125 ohm, pulls in >3.5V)
    "RELAY_SPDT_MACRO": "\n".join(
        [
            ".subckt RELAY_SPDT_MACRO cp cm com no nc",
            "Rcoil cp n1 125",
            "Lcoil n1 cm 20m",
            "Sno com no cp cm SW_NO",
            "Snc com nc cp cm SW_NC",
            ".model SW_NO SW(VT=3.5 VH=0.5 RON=0.05 ROFF=100Meg)",
            ".model SW_NC SW(VT=3.5 VH=0.5 RON=100Meg ROFF=0.05)",
            ".ends RELAY_SPDT_MACRO",
        ]
    ),
    # Generic phototransistor optocoupler: pins A K C E (CTR ≈ 1.0)
    "OPTO_STD": "\n".join(
        [
            ".subckt OPTO_STD anode cathode col emit",
            "Dled anode n1 D_OPTO",
            "Vsense n1 cathode DC 0",
            "Fphoto col emit Vsense 1.0",
            "Rce col emit 10Meg",
            ".model D_OPTO D(IS=1e-14 N=1.5 RS=2)",
            ".ends OPTO_STD",
        ]
    ),
    # Generic SPST switch (Ron=0.05 closed by default; pass Rstate=10Meg for open)
    "SW_SPST_MACRO": "\n".join(
        [
            ".subckt SW_SPST_MACRO a b params: Rstate=0.05",
            "Rsw a b {Rstate}",
            ".ends SW_SPST_MACRO",
        ]
    ),
    # Generic fuse (low series resistance default)
    "FUSE_STD": "\n".join(
        [
            ".subckt FUSE_STD a b params: Rfuse=0.05",
            "Rf a b {Rfuse}",
            ".ends FUSE_STD",
        ]
    ),
}
