// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import { AutocompleteRenderOptionState } from "@mui/material/Autocomplete";
import MenuItem from "@mui/material/MenuItem";
import { FzfResultItem } from "fzf";
import { useMemo, ReactNode } from "react";
import { FixedSizeList, ListChildComponentProps } from "react-window";
import { makeStyles } from "tss-react/mui";

import { HighlightChars } from "@lichtblick/suite-base/components/HighlightChars";

const Constants = Object.freeze({
  LISTBOX_PADDING: 8,
  ROW_HEIGHT: 26,
});

const useStyles = makeStyles()((theme) => ({
  item: {
    padding: 6,
    cursor: "pointer",
    minHeight: "100%",
    lineHeight: "calc(100% - 10px)",
    overflowWrap: "break-word",
    color: theme.palette.text.primary,

    // re-establish <mark /> styles because autocomplete is in Portal
    mark: {
      backgroundColor: "transparent",
      color: theme.palette.info.main,
      fontWeight: 700,
    },
  },
  itemHighlighted: {
    backgroundColor: theme.palette.action.hover,
  },
}));

/** type of each child 组件 from Autocomplete */
export type ListboxAdapterChild = [
  React.HTMLAttributes<HTMLLIElement>,
  FzfResultItem,
  AutocompleteRenderOptionState,
];

/**
 * React-window adapter to use virtualized list as autocomplete Listbox组件 to support
 * lists with thousands of elements without rendering all of them to DOM.
 *
 * From Autocomplete parent it receives list of children (which must conform to the
 * ListboxAdapterChild type), and props to apply to outer listbox element.
 */
export const ReactWindowListboxAdapter = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLElement>
>(function ListboxComponent(props, ref) {
  const { children, ...other } = props;
  const { className, ...rest } = other;

  const options = children as ListboxAdapterChild[];

  const longestChild = useMemo(
    () =>
      options.reduce((prev, item) => {
        if (item[1].item.length > prev.length) {
          return item[1].item;
        }
        return prev;
      }, ""),
    [options],
  );

  const totalHeight =
    2 * Constants.LISTBOX_PADDING + Constants.ROW_HEIGHT * Math.min(options.length, 16);

  // hidden div is trick to cause parent div to expand to width of longest child
  // in list. Without this, parent div would have width of 0 because FixedSizeList
  // places items using position absolute which means they do not impact size of their parent.
  return (
    <div ref={ref} {...rest}>
      <div style={{ visibility: "hidden", height: 0 }}>{longestChild}</div>
      <FixedSizeList<ListboxAdapterChild[]>
        height={totalHeight}
        itemCount={options.length}
        itemData={options}
        itemSize={Constants.ROW_HEIGHT}
        className={className}
        width="100%"
      >
        {FixedSizeListRenderRow}
      </FixedSizeList>
    </div>
  );
});

/** 渲染 individual row for FixedSizeList */
function FixedSizeListRenderRow(props: ListChildComponentProps<ListboxAdapterChild[]>): ReactNode {
  // data is array of all items, index is index of current row (item), and style
  // is position style for specific item
  const { data, index, style } = props;
  const { classes, cx } = useStyles();

  const dataSet = data[index];
  if (!dataSet) {
    return ReactNull;
  }

  const inlineStyle = {
    ...style,
    top: (style.top as number) + Constants.LISTBOX_PADDING,
  };

  const [optProps, item, opt] = dataSet;
  const itemValue = item.item;

  return (
    <div style={inlineStyle} key={itemValue}>
      <MenuItem
        {...optProps}
        dense
        component="span"
        data-highlighted={opt.selected}
        data-testid="autocomplete-item"
        className={cx(classes.item, {
          [classes.itemHighlighted]: opt.selected,
        })}
      >
        <HighlightChars str={itemValue} indices={item.positions} />
      </MenuItem>
    </div>
  );
}
