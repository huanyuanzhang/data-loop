// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import { CSSProperties, PropsWithChildren, forwardRef } from "react";
import { makeStyles } from "tss-react/mui";

const useStyles = makeStyles<StackProps>({ name: "FoxgloveStack" })((theme, props) => ({
  root: {
    display: props.inline === true ? "inline-flex" : "flex",
    flexDirection: props.direction,
    flex: props.flex,
    flexBasis: props.flexBasis,
    flexShrink: props.flexShrink,
    flexGrow: props.flexGrow,
    flexWrap: props.flexWrap,
    justifyContent: props.justifyContent,
    alignItems: props.alignItems,
    alignContent: props.alignContent,
    alignSelf: props.alignSelf,
    order: props.order,
    overflow: props.overflow,
    overflowX: props.overflowX,
    overflowY: props.overflowY,
    position: props.position,

    ...(props.zeroMinWidth === true && {
      minWidth: 0,
    }),
    ...(props.fullHeight === true && {
      height: "100%",
    }),
    ...(props.fullWidth === true && {
      width: "100%",
    }),
    ...(props.gap != undefined && {
      gap: theme.spacing(props.gap),
    }),
    ...(props.gapX != undefined && {
      rowGap: theme.spacing(props.gapX),
    }),
    ...(props.gapY != undefined && {
      columnGap: theme.spacing(props.gapY),
    }),
    ...(props.padding != undefined && {
      padding: theme.spacing(props.padding),
    }),
    ...(props.paddingX != undefined && {
      paddingLeft: theme.spacing(props.paddingX),
      paddingRight: theme.spacing(props.paddingX),
    }),
    ...(props.paddingY != undefined && {
      paddingTop: theme.spacing(props.paddingY),
      paddingBottom: theme.spacing(props.paddingY),
    }),
    ...(props.paddingTop != undefined && {
      paddingTop: theme.spacing(props.paddingTop),
    }),
    ...(props.paddingBottom != undefined && {
      paddingBottom: theme.spacing(props.paddingBottom),
    }),
    ...(props.paddingLeft != undefined && {
      paddingLeft: theme.spacing(props.paddingLeft),
    }),
    ...(props.paddingRight != undefined && {
      paddingRight: theme.spacing(props.paddingRight),
    }),
    ...(props.paddingBlock != undefined && {
      paddingBlock: theme.spacing(props.paddingBlock),
    }),
    ...(props.paddingBlockStart != undefined && {
      paddingBlockStart: theme.spacing(props.paddingBlockStart),
    }),
    ...(props.paddingBlockEnd != undefined && {
      paddingBlockEnd: theme.spacing(props.paddingBlockEnd),
    }),
    ...(props.paddingInline != undefined && {
      paddingInline: theme.spacing(props.paddingInline),
    }),
    ...(props.paddingInlineStart != undefined && {
      paddingInlineStart: theme.spacing(props.paddingInlineStart),
    }),
    ...(props.paddingInlineEnd != undefined && {
      paddingInlineEnd: theme.spacing(props.paddingInlineEnd),
    }),
  },
}));

/** 默认导出 forwardRef */
export default forwardRef<HTMLDivElement, PropsWithChildren<StackProps>>(
  function Stack(props, ref): React.JSX.Element {
    const {
      alignItems,
      alignSelf,
      children,
      className,
      direction = "column",
      flex,
      flexBasis,
      flexGrow,
      flexShrink,
      flexWrap,
      fullHeight = false,
      fullWidth = false,
      gap,
      gapX,
      gapY,
      inline = false,
      justifyContent,
      order,
      overflow,
      overflowX,
      overflowY,
      padding,
      paddingBottom,
      paddingLeft,
      paddingRight,
      paddingTop,
      paddingX,
      paddingY,
      paddingBlock,
      paddingBlockStart,
      paddingBlockEnd,
      paddingInline,
      paddingInlineStart,
      paddingInlineEnd,
      position,
      testId,
      style,
      zeroMinWidth = false,
      ...rest
    } = props;

    const { classes, cx } = useStyles({
      alignItems,
      alignSelf,
      direction,
      flex,
      flexBasis,
      flexGrow,
      flexShrink,
      flexWrap,
      fullHeight,
      fullWidth,
      gap,
      gapX,
      gapY,
      inline,
      justifyContent,
      order,
      overflow,
      overflowX,
      overflowY,
      padding,
      paddingBlock,
      paddingBlockEnd,
      paddingBlockStart,
      paddingBottom,
      paddingInline,
      paddingInlineEnd,
      paddingInlineStart,
      paddingLeft,
      paddingRight,
      paddingTop,
      paddingX,
      paddingY,
      position,
      testId,
      zeroMinWidth,
    });

    return (
      <div
        ref={ref}
        className={cx(classes.root, className)}
        style={style}
        data-testid={testId}
        {...rest}
      >
        {children}
      </div>
    );
  },
);

/** StackProps 属性类型 */
export type StackProps = {
  /** Class name applied to root element. */
  className?: string;

  /**
   * 定义`flex-direction` style property.
   * @default 'column'
   */
  direction?: CSSProperties["flexDirection"];

  /** Make stack 100% height. */
  fullHeight?: boolean;

  /** Make stack 100% height. */
  fullWidth?: boolean;

  /** 设置display to inline-flex property. */
  inline?: boolean;

  /** 定义`justify-content` style property. */
  justifyContent?: CSSProperties["justifyContent"];

  /** 定义`align-items` style property. */
  alignItems?: CSSProperties["alignItems"];

  /** 定义`align-content` style property. */
  alignContent?: CSSProperties["alignContent"];

  /** 定义`align-self` style property. */
  alignSelf?: CSSProperties["alignSelf"];

  /** 定义`gap` style property using `theme.spacing` increments. */
  gap?: number;

  /** 定义`rowGap` style property using `theme.spacing` increments. */
  gapX?: number;

  /** 定义`columnGap` style property using `theme.spacing` increments. */
  gapY?: number;

  /** 定义`overflow` style property. */
  overflow?: CSSProperties["overflow"];

  /** 定义`overflow-x` style property. */
  overflowX?: CSSProperties["overflowX"];

  /** 定义`overflow-y` style property. */
  overflowY?: CSSProperties["overflowY"];

  /** 定义`padding` style property using `theme.spacing` increments. */
  padding?: number;

  /**
   * 定义`padding-left` and `padding-right` style property using `theme.spacing` increments. */
  paddingX?: number;

  /** 定义padding-top` and `padding-bottom` style property using `theme.spacing` increments. */
  paddingY?: number;

  /** 定义vertical `padding-top` style property using `theme.spacing` increments. */
  paddingTop?: number;

  /** 定义vertical `padding-bottom` style property using `theme.spacing` increments. */
  paddingBottom?: number;

  /** 定义vertical `padding-left` style property using `theme.spacing` increments. */
  paddingLeft?: number;

  /** 定义vertical `padding-right` style property using `theme.spacing` increments. */
  paddingRight?: number;

  /** 定义vertical `padding-block` style property using `theme.spacing` increments. */
  paddingBlock?: number;

  /** 定义vertical `padding-block-start` style property using `theme.spacing` increments. */
  paddingBlockStart?: number;

  /** 定义vertical `padding-block-end` style property using `theme.spacing` increments. */
  paddingBlockEnd?: number;

  /** 定义vertical `padding-inline` style property using `theme.spacing` increments. */
  paddingInline?: number;

  /** 定义vertical `padding-inline-start` style property using `theme.spacing` increments. */
  paddingInlineStart?: number;

  /** 定义vertical `padding-inline-end` style property using `theme.spacing` increments. */
  paddingInlineEnd?: number;

  /** 定义`position` style property. */
  position?: CSSProperties["position"];

  /** 定义`data-testid` for testing purposes. */
  testId?: string;

  /** 定义`flex` style property. */
  flex?: CSSProperties["flex"];

  /** 定义`flex-grow` style property. */
  flexGrow?: CSSProperties["flexGrow"];

  /** 定义`flex-shrink` style property. */
  flexShrink?: CSSProperties["flexShrink"];

  /** 定义`flex-basis` style property. */
  flexBasis?: CSSProperties["flexBasis"];

  /** 定义`flex-wrap` style property. */
  flexWrap?: CSSProperties["flexWrap"];

  /** 定义`order` property. */
  order?: CSSProperties["order"];

  /** 设置minWidth to zero */
  zeroMinWidth?: boolean;

  /** CSS styles to apply to 组件. */
  style?: CSSProperties;

  /** HTML title attribute */
  title?: string;

  /** Standard pointer events. */
  onPointerDown?: React.DOMAttributes<HTMLDivElement>["onPointerDown"];
  onPointerEnter?: React.DOMAttributes<HTMLDivElement>["onPointerEnter"];
  onPointerLeave?: React.DOMAttributes<HTMLDivElement>["onPointerLeave"];
  onPointerMove?: React.DOMAttributes<HTMLDivElement>["onPointerMove"];
  onPointerOver?: React.DOMAttributes<HTMLDivElement>["onPointerOver"];
  onPointerUp?: React.DOMAttributes<HTMLDivElement>["onPointerUp"];
};
