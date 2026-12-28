#!/usr/bin/env python3
"""
Extract normalized 64-sample gait & idle curves from the 100STYLE BVH dataset.

Dataset credit:
  100STYLE Motion Capture Dataset — Ian Mason, Sebastian Starke, Taku Komura (2022),
  "Real-Time Style Modelling of Human Locomotion via Feature-Wise Transformations
  and Local Motion Phases", Proc. ACM Comput. Graph. Interact. Tech. (I3D 2022).
  License: CC-BY 4.0.

Coordinate output convention (matches MakeHumanCrowd / boris-bikes pose.js):
  Character-local right-handed space:
    -Z = forward, +Y = up, +X = right
  Euler order: YXZ => R = Ry(yaw) @ Rx(pitch) @ Rz(roll)
    pitch (+X): positive leans back (for upward bone) / swings hanging limb forward (-Z)
    yaw   (+Y): positive turns left (-X)
    roll  (+Z): positive tilts top toward left (-X)
  Displacements are in meters scaled to a 1.75 m reference height.
  Phase u in [0, 1) with 64 evenly spaced samples, u = 0 aligned to Left Heel Strike.
"""

from __future__ import annotations

import argparse
import csv
import json
import math
import os
from dataclasses import dataclass
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import numpy as np

SAMPLES = 64
REF_HEIGHT_M = 1.75

# Locomotion clips -> output style keys
LOCOMOTION_CLIPS: List[Tuple[str, str, str, dict]] = [
    ("neutral", "Neutral", "FW", {"isRun": False}),
    ("neutral_fr", "Neutral", "FR", {"isRun": True}),
    ("rushed", "Rushed", "FW", {"isRun": False}),
    ("handsInPockets", "HandsInPockets", "FW", {"isRun": False, "gripL": "pocket", "gripR": "pocket"}),
    ("old", "Old", "FW", {"isRun": False}),
    ("proud", "Proud", "FW", {"isRun": False}),
    ("strutting", "Strutting", "FW", {"isRun": False}),
    ("elated", "Elated", "FW", {"isRun": False}),
    ("depressed", "Depressed", "FW", {"isRun": False}),
    ("walkingStick", "WalkingStickRight", "FW", {"isRun": False, "gripR": "stick"}),
    ("onPhoneRight", "OnPhoneRight", "FW", {"isRun": False, "gripR": "call"}),
]

# Idle clips -> output idle keys
IDLE_CLIPS: List[Tuple[str, str, str, dict]] = [
    ("neutral", "Neutral", "ID", {}),
    ("handsInPockets", "HandsInPockets", "ID", {"gripL": "pocket", "gripR": "pocket"}),
    ("old", "Old", "ID", {}),
    ("onPhoneRight", "OnPhoneRight", "ID", {"gripR": "call"}),
]


@dataclass
class BVHJoint:
    name: str
    parent: int
    offset: np.ndarray  # (3,) in meters
    channels: List[str]
    channel_start: int


@dataclass
class BVHData:
    joints: List[BVHJoint]
    joint_index: Dict[str, int]
    frame_time: float
    frames: np.ndarray  # (N, C)


def parse_bvh(path: Path) -> BVHData:
    joints: List[BVHJoint] = []
    joint_index: Dict[str, int] = {}
    stack: List[int] = []
    channel_cursor = 0
    in_end_site = False
    frame_time = 1.0 / 60.0
    motion_start = -1

    with path.open("r", encoding="utf-8") as f:
        lines = f.readlines()

    for idx, raw in enumerate(lines):
        line = raw.strip()
        if not line:
            continue
        if line == "MOTION":
            motion_start = idx + 1
            break
        parts = line.split()
        tok = parts[0]
        if tok in ("ROOT", "JOINT"):
            name = parts[1]
            parent = stack[-1] if stack else -1
            j_idx = len(joints)
            joints.append(
                BVHJoint(
                    name=name,
                    parent=parent,
                    offset=np.zeros(3, dtype=np.float64),
                    channels=[],
                    channel_start=channel_cursor,
                )
            )
            joint_index[name] = j_idx
            stack.append(j_idx)
            in_end_site = False
        elif tok == "End":
            in_end_site = True
            stack.append(-2)
        elif tok == "OFFSET":
            if not in_end_site and stack and stack[-1] >= 0:
                # 100STYLE BVH offsets are in cm -> convert to meters
                joints[stack[-1]].offset = np.array(
                    [float(parts[1]), float(parts[2]), float(parts[3])], dtype=np.float64
                ) / 100.0
        elif tok == "CHANNELS":
            n_ch = int(parts[1])
            ch_names = parts[2 : 2 + n_ch]
            j = joints[stack[-1]]
            j.channels = ch_names
            j.channel_start = channel_cursor
            channel_cursor += n_ch
        elif tok == "}":
            popped = stack.pop()
            if popped == -2:
                in_end_site = False

    if motion_start < 0:
        raise ValueError(f"Missing MOTION section in {path}")

    data_start = motion_start
    for idx in range(motion_start, min(motion_start + 5, len(lines))):
        line = lines[idx].strip()
        if line.startswith("Frame Time:"):
            frame_time = float(line.split(":")[1].strip())
            data_start = idx + 1
            break

    frames = np.loadtxt(lines[data_start:], dtype=np.float64)
    if frames.ndim == 1:
        frames = frames[None, :]
    return BVHData(joints=joints, joint_index=joint_index, frame_time=frame_time, frames=frames)


def load_frame_cuts(csv_path: Path) -> Dict[str, Dict[str, Tuple[int, int]]]:
    cuts: Dict[str, Dict[str, Tuple[int, int]]] = {}
    with csv_path.open("r", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            style = row["STYLE_NAME"].strip()
            cuts[style] = {}
            for kind in ("FW", "FR", "ID", "BW", "BR", "SW", "SR"):
                sk = f"{kind}_START"
                ek = f"{kind}_STOP"
                if sk in row and ek in row and row[sk] != "N/A" and row[ek] != "N/A":
                    cuts[style][kind] = (int(row[sk]), int(row[ek]))
    return cuts


def euler_yxz_matrices(y_deg: np.ndarray, x_deg: np.ndarray, z_deg: np.ndarray) -> np.ndarray:
    """Vectorized R = Ry(y) @ Rx(x) @ Rz(z), returning shape (N, 3, 3)."""
    y = np.deg2rad(y_deg)
    x = np.deg2rad(x_deg)
    z = np.deg2rad(z_deg)
    cy, sy = np.cos(y), np.sin(y)
    cx, sx = np.cos(x), np.sin(x)
    cz, sz = np.cos(z), np.sin(z)
    out = np.empty((len(y), 3, 3), dtype=np.float64)
    out[:, 0, 0] = cy * cz + sy * sx * sz
    out[:, 0, 1] = -cy * sz + sy * sx * cz
    out[:, 0, 2] = sy * cx
    out[:, 1, 0] = cx * sz
    out[:, 1, 1] = cx * cz
    out[:, 1, 2] = -sx
    out[:, 2, 0] = -sy * cz + cy * sx * sz
    out[:, 2, 1] = sy * sz + cy * sx * cz
    out[:, 2, 2] = cy * cx
    return out


def compute_fk(bvh: BVHData, start: int, stop: int) -> Tuple[np.ndarray, np.ndarray]:
    """
    Compute world positions (N, J, 3) in meters and world rotation matrices (N, J, 3, 3)
    for frames[start:stop].
    """
    seg = bvh.frames[max(0, start) : min(len(bvh.frames), stop)]
    n_frames = len(seg)
    n_joints = len(bvh.joints)
    pos = np.zeros((n_frames, n_joints, 3), dtype=np.float64)
    rot = np.zeros((n_frames, n_joints, 3, 3), dtype=np.float64)

    for j_idx, j in enumerate(bvh.joints):
        c0 = j.channel_start
        ch = j.channels
        # Parse rotation channels (100STYLE uses Yrotation Xrotation Zrotation)
        y_deg = np.zeros(n_frames, dtype=np.float64)
        x_deg = np.zeros(n_frames, dtype=np.float64)
        z_deg = np.zeros(n_frames, dtype=np.float64)
        p_off = None
        for k, cname in enumerate(ch):
            col = seg[:, c0 + k]
            if cname == "Yrotation":
                y_deg = col
            elif cname == "Xrotation":
                x_deg = col
            elif cname == "Zrotation":
                z_deg = col
            elif cname == "Xposition":
                if p_off is None:
                    p_off = np.zeros((n_frames, 3), dtype=np.float64)
                p_off[:, 0] = col / 100.0
            elif cname == "Yposition":
                if p_off is None:
                    p_off = np.zeros((n_frames, 3), dtype=np.float64)
                p_off[:, 1] = col / 100.0
            elif cname == "Zposition":
                if p_off is None:
                    p_off = np.zeros((n_frames, 3), dtype=np.float64)
                p_off[:, 2] = col / 100.0

        r_local = euler_yxz_matrices(y_deg, x_deg, z_deg)
        if j.parent < 0:
            pos[:, j_idx, :] = p_off if p_off is not None else j.offset
            rot[:, j_idx, :, :] = r_local
        else:
            rp = rot[:, j.parent, :, :]
            pp = pos[:, j.parent, :]
            pos[:, j_idx, :] = pp + np.einsum("nij,j->ni", rp, j.offset)
            rot[:, j_idx, :, :] = np.einsum("nij,njk->nik", rp, r_local)

    return pos, rot


def extract_yxz_euler(R: np.ndarray) -> Tuple[np.ndarray, np.ndarray, np.ndarray]:
    """
    Decompose R = Ry(yaw) @ Rx(pitch) @ Rz(roll) (shape (N, 3, 3))
    into (pitch, yaw, roll) in radians matching MakeHumanCrowd euler3(x, y, z).
    """
    # R[1, 2] = -sin(x)
    sx = np.clip(-R[:, 1, 2], -1.0, 1.0)
    pitch = np.arcsin(sx)
    yaw = np.arctan2(R[:, 0, 2], R[:, 2, 2])
    roll = np.arctan2(R[:, 1, 0], R[:, 1, 1])
    return pitch, yaw, roll


def normalize_vec(v: np.ndarray) -> np.ndarray:
    n = np.linalg.norm(v, axis=-1, keepdims=True)
    return v / np.maximum(n, 1e-8)


def smooth_1d(arr: np.ndarray, win: int) -> np.ndarray:
    if win <= 1:
        return arr.copy()
    k = np.ones(win, dtype=np.float64) / win
    pad = win // 2
    padded = np.pad(arr, (pad, win - 1 - pad), mode="edge")
    return np.convolve(padded, k, mode="valid")


def circular_smooth(arr: np.ndarray, harmonics: int = 7) -> np.ndarray:
    """Smooth a 64-sample periodic cycle via truncated real FFT (guarantees exact C^inf wrap)."""
    fft = np.fft.rfft(arr)
    if harmonics < len(fft) - 1:
        fft[harmonics + 1 :] = 0.0
    return np.fft.irfft(fft, n=len(arr))


def compute_character_frame(
    pos: np.ndarray,
    rot: np.ndarray,
    jidx: Dict[str, int],
    ft: float,
    is_idle: bool,
) -> Tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """
    Compute smoothed horizontal heading frame per frame.
    In 100STYLE rest pose: +Z is forward, +X is left, +Y is up.
    We construct the MakeHuman/boris-bikes character-local basis:
      fwd_mh = -Z_char (facing direction in world XZ)
      right_mh = +X_char (world right = cross(fwd_mh, +Y))
      up_mh = +Y_char = (0, 1, 0)
    Returns:
      fwd_xz: (N, 3) unit horizontal forward vector
      right_xz: (N, 3) unit horizontal right vector
      heading_yaw: (N,) unwrapped heading angle in radians
      root_fwd_speed: (N,) instantaneous horizontal speed along fwd_xz (m/s)
    """
    # Use average of hips + chest forward (+Z column of rotation matrix)
    hips_f = rot[:, jidx["Hips"], :, 2].copy()
    chest_f = rot[:, jidx["Chest4"], :, 2].copy()
    fwd = hips_f + chest_f
    fwd[:, 1] = 0.0
    fwd = normalize_vec(fwd)

    # Smooth heading direction over ~0.35s so instantaneous pelvis/chest twist doesn't pollute the heading frame!
    win = max(5, int(round(0.35 / ft)))
    if is_idle:
        win = max(15, int(round(1.0 / ft)))
    fwd_s = np.stack([smooth_1d(fwd[:, 0], win), np.zeros(len(fwd)), smooth_1d(fwd[:, 2], win)], axis=-1)
    fwd_s = normalize_vec(fwd_s)

    # Right vector in world: cross(fwd, up) where up=(0,1,0) => (-fwd_z, 0, fwd_x)
    # Wait: check right-handedness!
    # In MakeHuman local space: +X = right, +Y = up, -Z = forward => +Z = backward.
    # cross(+X, +Y) = +Z = -fwd => cross(fwd, +Y) = +X!
    # Let's check with fwd = (0, 0, -1), up = (0, 1, 0):
    # cross((0,0,-1), (0,1,0)) = (0*0 - (-1)*1, (-1)*0 - 0*0, 0*1 - 0*0) = (+1, 0, 0) = +X (right)!
    # Check with fwd = (0, 0, +1) (100STYLE T-pose):
    # cross((0,0,+1), (0,1,0)) = (-1, 0, 0) => Right side in 100STYLE IS -X! Matches 100%!
    right_s = np.stack([-fwd_s[:, 2], np.zeros(len(fwd_s)), fwd_s[:, 0]], axis=-1)
    heading_yaw = np.unwrap(np.arctan2(fwd_s[:, 0], fwd_s[:, 2]))

    # Root velocity in world XZ projected onto fwd_s
    hips_p = pos[:, jidx["Hips"], :]
    vel = np.gradient(hips_p, ft, axis=0)
    vel[:, 1] = 0.0
    root_fwd_speed = np.einsum("ni,ni->n", vel, fwd_s)
    return fwd_s, right_s, heading_yaw, root_fwd_speed


def extract_frame_features(
    pos: np.ndarray,
    rot: np.ndarray,
    jidx: Dict[str, int],
    fwd_s: np.ndarray,
    right_s: np.ndarray,
    body_scale: float,
    ref_hip_y: float,
    ref_ankle_y: float,
    cal_rots: Dict[str, np.ndarray],
) -> Dict[str, np.ndarray]:
    """
    Extract all MakeHuman-compatible per-frame anatomical features for frames [0..N-1].
    Calibration matrices from Neutral_ID remove static BVH bind/sensor pitch offsets so
    Neutral_ID stands upright looking straight ahead (0 pitch/yaw/roll).
    """
    n = len(pos)
    up = np.broadcast_to(np.array([0.0, 1.0, 0.0]), (n, 3))
    # World-to-MakeHuman-character rotation matrix W2C (N, 3, 3):
    # rows are [right (+X), up (+Y), back (+Z = -fwd)]
    W2C = np.stack([right_s, up, -fwd_s], axis=1)  # (N, 3, 3)

    # 180-deg Y-rotation mapping 100STYLE local axes (+Z fwd, +X left) to MakeHuman (-Z fwd, +X right)
    R_y180 = np.diag([-1.0, 1.0, -1.0])

    def joint_rot_char(jname: str) -> np.ndarray:
        R_w = rot[:, jidx[jname], :, :]
        R_raw = np.einsum("nij,njk,kl->nil", W2C, R_w, R_y180)
        R_cal_inv = cal_rots[jname].T
        return np.einsum("nij,jk->nik", R_raw, R_cal_inv)

    def pos_char(jname: str, origin: np.ndarray) -> np.ndarray:
        dp = pos[:, jidx[jname], :] - origin
        return np.einsum("nij,nj->ni", W2C, dp)

    hips_p = pos[:, jidx["Hips"], :]
    # Pelvis bob relative to standing reference hip height (scaled to 1.75m)
    pelvis_y_rel = (hips_p[:, 1] - ref_hip_y) * body_scale

    # Pelvis lateral sway relative to midpoint of left & right ankles
    la_p = pos[:, jidx["LeftAnkle"], :]
    ra_p = pos[:, jidx["RightAnkle"], :]
    feet_mid = 0.5 * (la_p + ra_p)
    pelvis_sway = np.einsum("ni,ni->n", hips_p - feet_mid, right_s) * body_scale

    # Pelvis, chest, head calibrated character-space Euler angles
    R_hips_c = joint_rot_char("Hips")
    R_chest_c = joint_rot_char("Chest4")
    R_head_c = joint_rot_char("Head")

    pelvis_pitch, pelvis_yaw, pelvis_roll = extract_yxz_euler(R_hips_c)
    chest_pitch, chest_yaw, chest_roll = extract_yxz_euler(R_chest_c)
    head_pitch, head_yaw, head_roll = extract_yxz_euler(R_head_c)

    # Legs: anatomical hip flexion, knee flexion, ankle pitch, foot lift, foot lateral X
    features: Dict[str, np.ndarray] = {
        "pelvisBob": pelvis_y_rel,
        "pelvisSway": pelvis_sway,
        "pelvisPitch": pelvis_pitch,
        "pelvisYaw": pelvis_yaw,
        "pelvisRoll": pelvis_roll,
        "spinePitch": chest_pitch,
        "spineYaw": chest_yaw,
        "spineRoll": chest_roll,
        "headPitch": head_pitch,
        "headYaw": head_yaw,
        "headRoll": head_roll,
    }

    for side, sg in (("L", -1.0), ("R", 1.0)):
        prefix = "Left" if side == "L" else "Right"
        hip_p = pos_char(f"{prefix}Hip", hips_p)
        knee_p = pos_char(f"{prefix}Knee", hips_p)
        ankle_p = pos_char(f"{prefix}Ankle", hips_p)
        toe_p = pos_char(f"{prefix}Toe", hips_p)

        u_thigh = normalize_vec(knee_p - hip_p)
        u_shin = normalize_vec(ankle_p - knee_p)
        u_foot = normalize_vec(toe_p - ankle_p)

        # Hip flexion: positive = thigh forward (-Z) relative to straight down (-Y)
        hip_flex = np.arctan2(-u_thigh[:, 2], -u_thigh[:, 1])
        # Knee flexion: angle between thigh and shin (>= 0)
        knee_flex = np.arccos(np.clip(np.einsum("ni,ni->n", u_thigh, u_shin), -1.0, 1.0))
        # Ankle/foot pitch relative to standing flat foot elevation
        rest_foot_vec = np.array([0.0, -0.09699830, -0.19151588])
        rest_foot_elev = math.atan2(rest_foot_vec[1], -rest_foot_vec[2])
        foot_elev = np.arctan2(u_foot[:, 1], -u_foot[:, 2])
        ankle_flex = foot_elev - rest_foot_elev

        # Foot lift: ankle height above standing reference ankle height (meters, >= 0)
        foot_lift = np.maximum(0.0, (pos[:, jidx[f"{prefix}Ankle"], 1] - ref_ankle_y) * body_scale)

        # Lateral foot X offset in MakeHuman space (L is -X, R is +X)
        foot_x = ankle_p[:, 0] * body_scale

        features[f"hipFlex{side}"] = hip_flex
        features[f"kneeFlex{side}"] = knee_flex
        features[f"ankleFlex{side}"] = ankle_flex
        features[f"footLift{side}"] = foot_lift
        features[f"footX{side}"] = foot_x

    # Arms: extract calibrated-chest-local upper arm & forearm directions -> 4 anatomical angles per arm
    for side, sg in (("L", -1.0), ("R", 1.0)):
        prefix = "Left" if side == "L" else "Right"
        sh_c = pos_char(f"{prefix}Shoulder", hips_p)
        el_c = pos_char(f"{prefix}Elbow", hips_p)
        wr_c = pos_char(f"{prefix}Wrist", hips_p)

        u_arm_c = normalize_vec(el_c - sh_c)
        u_fore_c = normalize_vec(wr_c - el_c)

        u_arm = np.einsum("nji,nj->ni", R_chest_c, u_arm_c)
        u_fore = np.einsum("nji,nj->ni", R_chest_c, u_fore_c)

        # shoulderAbd: outward abduction from sagittal plane (sg * u_arm.x)
        sh_abd = np.arcsin(np.clip(sg * u_arm[:, 0], -0.999, 0.999))
        # shoulderPitch: sagittal swing from straight down (-Y) toward forward (-Z)
        sh_pitch = np.arctan2(-u_arm[:, 2], -u_arm[:, 1])
        # elbowFlex: angle between upper arm and forearm [0, pi]
        el_flex = np.arccos(np.clip(np.einsum("ni,ni->n", u_arm, u_fore), -1.0, 1.0))

        f_arm = np.stack([np.zeros(n), np.sin(sh_pitch), -np.cos(sh_pitch)], axis=-1)
        m_arm = normalize_vec(np.cross(f_arm, u_arm)) * sg

        comp_f = np.einsum("ni,ni->n", u_fore, f_arm)
        comp_m = np.einsum("ni,ni->n", u_fore, m_arm)
        el_inward = np.arctan2(comp_m, comp_f)

        features[f"shoulderPitch{side}"] = sh_pitch
        features[f"shoulderAbd{side}"] = sh_abd
        features[f"elbowFlex{side}"] = el_flex
        features[f"elbowInward{side}"] = el_inward

    return features


def detect_foot_contacts(
    pos: np.ndarray,
    jidx: Dict[str, int],
    ft: float,
    ref_ankle_y: float,
    is_run: bool,
) -> Tuple[np.ndarray, np.ndarray]:
    """Detect binary foot contact arrays (L, R) in [0, 1] using ankle/toe speed and height."""
    contacts = []
    for prefix in ("Left", "Right"):
        ankle = pos[:, jidx[f"{prefix}Ankle"], :]
        toe = pos[:, jidx[f"{prefix}Toe"], :]
        # Foot horizontal speed (min of ankle and toe speeds)
        va = np.linalg.norm(np.gradient(ankle[:, [0, 2]], ft, axis=0), axis=1)
        vt = np.linalg.norm(np.gradient(toe[:, [0, 2]], ft, axis=0), axis=1)
        v_foot = np.minimum(va, vt)
        h_ankle = ankle[:, 1] - ref_ankle_y

        # Adaptive threshold based on foot speed distribution (works for both Old 0.25m/s and Run 2.0m/s)
        v_p75 = float(np.percentile(v_foot, 75))
        v_thresh = max(0.18, min(0.55 if is_run else 0.35, v_p75 * 0.28))
        h_thresh = 0.08 if is_run else 0.065
        c = ((v_foot < v_thresh) & (h_ankle < h_thresh)).astype(np.float64)
        # Morphological debounce (~50ms)
        win = max(3, int(round(0.05 / ft)))
        c = (smooth_1d(c, win) > 0.5).astype(np.float64)
        contacts.append(c)
    return contacts[0], contacts[1]


def find_gait_cycles(
    pos: np.ndarray,
    jidx: Dict[str, int],
    fwd_s: np.ndarray,
    heading_yaw: np.ndarray,
    root_fwd_speed: np.ndarray,
    contact_l: np.ndarray,
    ft: float,
    is_run: bool,
) -> List[Tuple[int, int, float, float]]:
    """
    Find clean straight-walking full gait cycles [i0, i1] starting and ending at Left Heel Strike.
    Returns list of (i0, i1, stride_m, speed_ms).
    """
    hips_p = pos[:, jidx["Hips"], :]
    la_p = pos[:, jidx["LeftAnkle"], :]
    ra_p = pos[:, jidx["RightAnkle"], :]

    # Forward projection of left ankle relative to hips (positive = left foot in front of hips)
    lf_fwd = np.einsum("ni,ni->n", la_p - hips_p, fwd_s)
    rf_fwd = np.einsum("ni,ni->n", ra_p - hips_p, fwd_s)
    # Smooth slightly to eliminate mocap jitter
    sig = smooth_1d(lf_fwd - rf_fwd, max(3, int(round(0.05 / ft))))

    # Find local maxima of (left_foot_fwd - right_foot_fwd): these coincide closely with Left Heel Strike!
    min_sep = max(18, int(round((0.45 if is_run else 0.70) / ft)))
    peaks: List[int] = []
    for i in range(2, len(sig) - 2):
        if sig[i] > sig[i - 1] and sig[i] >= sig[i + 1] and sig[i] > 0.06:
            if not peaks or (i - peaks[-1]) >= min_sep:
                peaks.append(i)
            elif sig[i] > sig[peaks[-1]]:
                peaks[-1] = i

    # Refine each peak to exact left heel-strike: first frame near peak where contact_l rises 0->1
    lhs_events: List[int] = []
    search_r = max(4, int(round(0.14 / ft)))
    for pk in peaks:
        lo = max(1, pk - search_r)
        hi = min(len(contact_l) - 1, pk + search_r)
        rises = [t for t in range(lo, hi) if contact_l[t] > 0.5 and contact_l[t - 1] <= 0.5]
        if rises:
            best = min(rises, key=lambda t: abs(t - pk))
            lhs_events.append(best)
        else:
            lhs_events.append(pk)

    # Filter consecutive pairs into straight steady-state cycles
    spd_smooth = smooth_1d(root_fwd_speed, max(5, int(round(0.25 / ft))))
    yaw_rate = np.abs(np.gradient(heading_yaw, ft))
    yaw_rate_smooth = smooth_1d(yaw_rate, max(5, int(round(0.25 / ft))))

    # Steady forward speed target: top 55th-95th percentile of positive speeds
    pos_spds = spd_smooth[spd_smooth > 0.08]
    if len(pos_spds) < 30:
        return []
    spd_p65 = float(np.percentile(pos_spds, 65))
    spd_min = spd_p65 * 0.72
    spd_max = float(np.percentile(pos_spds, 98)) * 1.15

    candidates: List[Tuple[int, int, float, float, float]] = []
    for a, b in zip(lhs_events[:-1], lhs_events[1:]):
        dur = (b - a) * ft
        if dur < (0.45 if is_run else 0.65) or dur > 4.2:
            continue
        disp_vec = hips_p[b] - hips_p[a]
        disp_xz = math.hypot(disp_vec[0], disp_vec[2])
        # Net heading change across cycle must be small (straight pass, not turning around!)
        d_yaw = abs(float(heading_yaw[b] - heading_yaw[a]))
        max_yaw_rate = float(np.max(yaw_rate_smooth[a : b + 1]))
        mean_spd = disp_xz / dur
        min_seg_spd = float(np.min(spd_smooth[a : b + 1]))
        if d_yaw > 0.35 or max_yaw_rate > 0.65:
            continue
        if mean_spd < spd_min or mean_spd > spd_max:
            continue
        if min_seg_spd < spd_min * 0.55:
            continue
        # Path straightness: displacement / integrated path length
        step_d = np.linalg.norm(np.diff(hips_p[a : b + 1, [0, 2]], axis=0), axis=1).sum()
        if step_d < 0.15 or (disp_xz / step_d) < 0.94:
            continue
        candidates.append((a, b, disp_xz, mean_spd, d_yaw))

    # Relax turning threshold slightly if very few candidates found
    if len(candidates) < 3:
        for a, b in zip(lhs_events[:-1], lhs_events[1:]):
            dur = (b - a) * ft
            if dur < 0.45 or dur > 4.5:
                continue
            disp_vec = hips_p[b] - hips_p[a]
            disp_xz = math.hypot(disp_vec[0], disp_vec[2])
            d_yaw = abs(float(heading_yaw[b] - heading_yaw[a]))
            mean_spd = disp_xz / dur
            if d_yaw > 0.65 or mean_spd < spd_p65 * 0.5:
                continue
            candidates.append((a, b, disp_xz, mean_spd, d_yaw))

    # Sort by closeness to median speed and straightness, keep best up to 24 cycles
    if not candidates:
        return []
    med_spd = float(np.median([c[3] for c in candidates]))
    med_str = float(np.median([c[2] for c in candidates]))
    candidates.sort(key=lambda c: abs(c[3] - med_spd) / max(med_spd, 0.1) + 0.5 * abs(c[2] - med_str) / max(med_str, 0.1) + 0.5 * c[4])
    best = candidates[: min(24, max(4, len(candidates) // 2))]
    return [(a, b, s, v) for (a, b, s, v, _) in best]


def resample_cycle(arr: np.ndarray, a: int, b: int, n_samples: int = SAMPLES) -> np.ndarray:
    t_src = np.linspace(0.0, 1.0, b - a + 1)
    t_dst = np.linspace(0.0, 1.0, n_samples, endpoint=False)
    return np.interp(t_dst, t_src, arr[a : b + 1])


def resample_angle_cycle(arr: np.ndarray, a: int, b: int, n_samples: int = SAMPLES) -> np.ndarray:
    """Resample an angle array safely via unwrap."""
    unwrapped = np.unwrap(arr[a : b + 1])
    t_src = np.linspace(0.0, 1.0, b - a + 1)
    t_dst = np.linspace(0.0, 1.0, n_samples, endpoint=False)
    return np.interp(t_dst, t_src, unwrapped)


ANGLE_KEYS = {
    "pelvisPitch",
    "pelvisYaw",
    "pelvisRoll",
    "spinePitch",
    "spineYaw",
    "spineRoll",
    "headPitch",
    "headYaw",
    "headRoll",
    "hipFlexL",
    "hipFlexR",
    "kneeFlexL",
    "kneeFlexR",
    "ankleFlexL",
    "ankleFlexR",
    "shoulderPitchL",
    "shoulderAbdL",
    "elbowFlexL",
    "elbowInwardL",
    "shoulderPitchR",
    "shoulderAbdR",
    "elbowFlexR",
    "elbowInwardR",
}


def process_locomotion(
    bvh_path: Path,
    cut: Tuple[int, int],
    meta: dict,
    ref_hip_y: float,
    ref_ankle_y: float,
    body_scale: float,
    cal_rots: Dict[str, np.ndarray],
) -> dict:
    bvh = parse_bvh(bvh_path)
    pos, rot = compute_fk(bvh, cut[0], cut[1])
    ft = bvh.frame_time
    is_run = bool(meta.get("isRun", False))

    fwd_s, right_s, heading_yaw, root_fwd_speed = compute_character_frame(pos, rot, bvh.joint_index, ft, is_idle=False)
    contact_l, contact_r = detect_foot_contacts(pos, bvh.joint_index, ft, ref_ankle_y, is_run)
    cycles = find_gait_cycles(pos, bvh.joint_index, fwd_s, heading_yaw, root_fwd_speed, contact_l, ft, is_run)
    if not cycles:
        raise RuntimeError(f"No valid straight gait cycles found in {bvh_path.name}")

    feats = extract_frame_features(
        pos, rot, bvh.joint_index, fwd_s, right_s, body_scale, ref_hip_y, ref_ankle_y, cal_rots
    )
    feats["contactL"] = contact_l
    feats["contactR"] = contact_r

    # Average resampled curves across selected straight cycles
    curves: Dict[str, List[float]] = {}
    for key, arr in feats.items():
        if key in ANGLE_KEYS:
            # Circular mean per sample handles angle wraparound cleanly
            stack = np.stack([resample_angle_cycle(arr, a, b) for (a, b, _, _) in cycles], axis=0)
            avg = np.arctan2(np.mean(np.sin(stack), axis=0), np.mean(np.cos(stack), axis=0))
            # Unwrap along cycle and keep continuous
            avg = np.unwrap(avg)
            # Re-center near median
            avg -= round(float(np.median(avg)) / (2.0 * math.pi)) * (2.0 * math.pi)
        else:
            stack = np.stack([resample_cycle(arr, a, b) for (a, b, _, _) in cycles], axis=0)
            avg = np.mean(stack, axis=0)

        if key in ("contactL", "contactR"):
            sm = np.clip(circular_smooth(avg, harmonics=10), 0.0, 1.0)
        else:
            sm = circular_smooth(avg, harmonics=7)
            if key in ("footLiftL", "footLiftR", "kneeFlexL", "kneeFlexR", "elbowFlexL", "elbowFlexR"):
                sm = np.maximum(0.0, sm)

        curves[key] = [round(float(v), 4) for v in sm]

    # Split pelvisBob into constant height offset + zero-mean oscillation
    bob_arr = np.array(curves["pelvisBob"], dtype=np.float64)
    pelvis_offset = float(np.mean(bob_arr))
    curves["pelvisBob"] = [round(float(v - pelvis_offset), 4) for v in bob_arr]

    strides = [s * body_scale for (_, _, s, _) in cycles]
    speeds = [v * body_scale for (_, _, _, v) in cycles]
    durs = [(b - a) * ft for (a, b, _, _) in cycles]
    mean_stride = float(np.mean(strides))
    mean_speed = float(np.mean(speeds))
    mean_dur = float(np.mean(durs))

    stance_l = float(np.mean(curves["contactL"]))
    stance_r = float(np.mean(curves["contactR"]))
    # Find right heel strike phase (0..1) from contactR rising edge (closest to 0.5)
    cr = np.array(curves["contactR"])
    rises_r = [i for i in range(SAMPLES) if cr[i] >= 0.5 and cr[(i - 1) % SAMPLES] < 0.5]
    if rises_r:
        rhs_idx = min(rises_r, key=lambda i: abs(i / SAMPLES - 0.5))
        right_phase = float(rhs_idx) / SAMPLES
    else:
        right_phase = 0.5

    out = {
        "source": bvh_path.name,
        "framesCut": [cut[0], cut[1]],
        "cyclesAveraged": len(cycles),
        "isRun": is_run,
        "refSpeed": round(mean_speed, 4),
        "stride": round(mean_stride, 4),
        "stridePerUnitSpeed": round(mean_stride / max(mean_speed, 0.05), 4),
        "cycleDuration": round(mean_dur, 4),
        "stanceRatioL": round(float(np.clip(stance_l, 0.28, 0.82)), 4),
        "stanceRatioR": round(float(np.clip(stance_r, 0.28, 0.82)), 4),
        "rightPhaseOffset": round(right_phase, 4),
        "pelvisHeightOffset": round(pelvis_offset, 4),
        "samples": SAMPLES,
        "curves": curves,
    }
    if "gripL" in meta:
        out["gripL"] = meta["gripL"]
    if "gripR" in meta:
        out["gripR"] = meta["gripR"]
    return out


def process_idle(
    bvh_path: Path,
    cut: Tuple[int, int],
    meta: dict,
    ref_hip_y: float,
    ref_ankle_y: float,
    body_scale: float,
    cal_rots: Dict[str, np.ndarray],
) -> dict:
    bvh = parse_bvh(bvh_path)
    pos, rot = compute_fk(bvh, cut[0], cut[1])
    ft = bvh.frame_time
    n_total = len(pos)

    fwd_s, right_s, _, _ = compute_character_frame(pos, rot, bvh.joint_index, ft, is_idle=True)
    feats = extract_frame_features(
        pos, rot, bvh.joint_index, fwd_s, right_s, body_scale, ref_hip_y, ref_ankle_y, cal_rots
    )

    # Take a calm ~8-second window from the middle of the idle clip and crossfade loop edges cleanly
    target_dur = min(8.0, n_total * ft * 0.7)
    win_n = min(n_total - 2, max(64, int(round(target_dur / ft))))
    i0 = (n_total - win_n) // 2
    i1 = i0 + win_n
    fade_n = max(12, min(win_n // 5, int(round(1.0 / ft))))

    curves: Dict[str, List[float]] = {}
    t_dst = np.linspace(0.0, 1.0, SAMPLES, endpoint=False)
    for key, arr in feats.items():
        seg = arr[i0:i1].copy()
        if key in ANGLE_KEYS:
            seg = np.unwrap(seg)
            seg -= round(float(np.median(seg)) / (2.0 * math.pi)) * (2.0 * math.pi)
        # Smooth overlap-blend ends so loop wraps cleanly
        if i1 + fade_n < n_total:
            tail = arr[i1 : i1 + fade_n]
            if key in ANGLE_KEYS:
                tail = np.unwrap(np.concatenate([seg[-1:], tail]))[1:]
            w = 0.5 - 0.5 * np.cos(np.linspace(0.0, math.pi, fade_n))
            seg[:fade_n] = seg[:fade_n] * w + tail * (1.0 - w)
        t_src = np.linspace(0.0, 1.0, len(seg), endpoint=False)
        res = np.interp(t_dst, t_src, seg)
        sm = circular_smooth(res, harmonics=6)
        if key in ("footLiftL", "footLiftR", "kneeFlexL", "kneeFlexR", "elbowFlexL", "elbowFlexR"):
            sm = np.maximum(0.0, sm)
        curves[key] = [round(float(v), 4) for v in sm]

    bob_arr = np.array(curves["pelvisBob"], dtype=np.float64)
    pelvis_offset = float(np.mean(bob_arr))
    curves["pelvisBob"] = [round(float(v - pelvis_offset), 4) for v in bob_arr]

    out = {
        "source": bvh_path.name,
        "framesCut": [cut[0], cut[1]],
        "duration": round(win_n * ft, 3),
        "pelvisHeightOffset": round(pelvis_offset, 4),
        "samples": SAMPLES,
        "curves": curves,
    }
    if "gripL" in meta:
        out["gripL"] = meta["gripL"]
    if "gripR" in meta:
        out["gripR"] = meta["gripR"]
    return out


def mean_rotation_so3(mats: np.ndarray) -> np.ndarray:
    """Compute closest SO(3) rotation matrix to the arithmetic mean of (N, 3, 3) rotations via SVD."""
    M = np.mean(mats, axis=0)
    U, _, Vt = np.linalg.svd(M)
    R = U @ Vt
    if np.linalg.det(R) < 0:
        U[:, -1] *= -1.0
        R = U @ Vt
    return R


def measure_neutral_reference(
    bvh_dir: Path, cuts: Dict[str, Dict[str, Tuple[int, int]]]
) -> Tuple[float, float, float, Dict[str, np.ndarray]]:
    """Measure actor standing height, reference hip/ankle Y, and Neutral_ID bind-pose calibration rotations."""
    bvh = parse_bvh(bvh_dir / "Neutral_ID.bvh")
    cut = cuts["Neutral"]["ID"]
    pos, rot = compute_fk(bvh, cut[0], cut[1])
    jidx = bvh.joint_index
    hip_y = float(np.median(pos[:, jidx["Hips"], 1]))
    ankle_y = float(np.median(0.5 * (pos[:, jidx["LeftAnkle"], 1] + pos[:, jidx["RightAnkle"], 1])))
    head_y = float(np.median(pos[:, jidx["Head"], 1]))
    actor_height = head_y + 0.171
    body_scale = REF_HEIGHT_M / max(actor_height, 1.2)

    fwd_s, right_s, _, _ = compute_character_frame(pos, rot, jidx, bvh.frame_time, is_idle=True)
    up = np.broadcast_to(np.array([0.0, 1.0, 0.0]), (len(pos), 3))
    W2C = np.stack([right_s, up, -fwd_s], axis=1)
    R_y180 = np.diag([-1.0, 1.0, -1.0])

    cal_rots: Dict[str, np.ndarray] = {}
    for jname in ("Hips", "Chest4", "Head"):
        R_raw = np.einsum("nij,njk,kl->nil", W2C, rot[:, jidx[jname], :, :], R_y180)
        cal_rots[jname] = mean_rotation_so3(R_raw)

    return hip_y, ankle_y, body_scale, cal_rots


def main() -> None:
    parser = argparse.ArgumentParser(description="Convert 100STYLE BVH clips into compact 64-sample gait JSON.")
    parser.add_argument(
        "--src",
        type=Path,
        default=Path(__file__).resolve().parent.parent.parent / "vendor-repos" / "100style" / "extracted",
        help="Directory containing extracted 100STYLE BVH files and Frame_Cuts.csv (override via --src)",
    )
    parser.add_argument(
        "--out",
        type=Path,
        default=Path("public/data/gaits/100style.json"),
        help="Output JSON path",
    )
    args = parser.parse_args()

    cuts = load_frame_cuts(args.src / "Frame_Cuts.csv")
    ref_hip_y, ref_ankle_y, body_scale, cal_rots = measure_neutral_reference(args.src, cuts)
    print(f"Reference Neutral_ID: hipY={ref_hip_y:.4f}m ankleY={ref_ankle_y:.4f}m scale={body_scale:.4f}")

    gaits: Dict[str, dict] = {}
    for key, style_name, kind, meta in LOCOMOTION_CLIPS:
        bvh_path = args.src / f"{style_name}_{kind}.bvh"
        cut = cuts[style_name][kind]
        entry = process_locomotion(bvh_path, cut, meta, ref_hip_y, ref_ankle_y, body_scale, cal_rots)
        gaits[key] = entry
        c = entry["curves"]
        print(
            f"[LOCO] {key:15s} cycles={entry['cyclesAveraged']:2d} v={entry['refSpeed']:.2f}m/s "
            f"stride={entry['stride']:.2f}m s/v={entry['stridePerUnitSpeed']:.2f}s "
            f"stL/R={entry['stanceRatioL']:.2f}/{entry['stanceRatioR']:.2f} "
            f"bob={min(c['pelvisBob']):+.3f}..{max(c['pelvisBob']):+.3f} "
            f"spPitch={np.mean(c['spinePitch']):+.2f} hdPitch={np.mean(c['headPitch']):+.2f} "
            f"shL={min(c['shoulderPitchL']):+.2f}..{max(c['shoulderPitchL']):+.2f} "
            f"shR={min(c['shoulderPitchR']):+.2f}..{max(c['shoulderPitchR']):+.2f} "
            f"elR={np.mean(c['elbowFlexR']):.2f}"
        )

    idles: Dict[str, dict] = {}
    for key, style_name, kind, meta in IDLE_CLIPS:
        bvh_path = args.src / f"{style_name}_{kind}.bvh"
        cut = cuts[style_name][kind]
        entry = process_idle(bvh_path, cut, meta, ref_hip_y, ref_ankle_y, body_scale, cal_rots)
        idles[key] = entry
        c = entry["curves"]
        print(
            f"[IDLE] {key:15s} dur={entry['duration']:.1f}s "
            f"spPitch={np.mean(c['spinePitch']):+.2f} hdPitch={np.mean(c['headPitch']):+.2f} "
            f"shL={np.mean(c['shoulderPitchL']):+.2f} shR={np.mean(c['shoulderPitchR']):+.2f} "
            f"elL={np.mean(c['elbowFlexL']):.2f} elR={np.mean(c['elbowFlexR']):.2f}"
        )

    payload = {
        "version": 1,
        "credit": "100STYLE Motion Capture Dataset (Ian Mason, Sebastian Starke, Taku Komura, 2022, CC-BY 4.0)",
        "samples": SAMPLES,
        "refHeightM": REF_HEIGHT_M,
        "gaits": gaits,
        "idles": idles,
    }

    args.out.parent.mkdir(parents=True, exist_ok=True)
    with args.out.open("w", encoding="utf-8") as f:
        json.dump(payload, f, separators=(",", ":"))

    size_kb = os.path.getsize(args.out) / 1024.0
    print(f"Wrote {args.out} ({size_kb:.1f} KB)")


if __name__ == "__main__":
    main()
