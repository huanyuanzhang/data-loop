/** @jest-environment jsdom */

// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { createTheme, ThemeProvider } from "@mui/material/styles";
import { fireEvent, render, screen } from "@testing-library/react";

import { NumberInput } from "./NumberInput";

describe("NumberInput", () => {
  it("keeps focus when a click produces a small pointer movement", () => {
    const onChange = jest.fn();

    render(
      <ThemeProvider theme={createTheme()}>
        <NumberInput value={10} onChange={onChange} />
      </ThemeProvider>,
    );

    const input = screen.getByRole("spinbutton");
    input.focus();
    fireEvent.pointerDown(input, {
      button: 0,
      clientX: 100,
      clientY: 20,
      pointerId: 1,
    });
    fireEvent.pointerMove(input, {
      buttons: 1,
      clientX: 101,
      clientY: 20,
      pointerId: 1,
    });

    expect(document.activeElement).toBe(input);
    expect(onChange).not.toHaveBeenCalled();
  });
});
