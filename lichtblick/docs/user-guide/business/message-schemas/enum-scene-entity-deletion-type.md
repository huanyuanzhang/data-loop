---
title: SceneEntityDeletionType
---

# SceneEntityDeletionType

An enumeration that specifies the scope of entities targeted by a `SceneEntityDeletion` command.

## Parent type

`SceneEntityDeletionType` appears in the [`SceneEntityDeletion`](./scene-entity-deletion) message schema.

## Values

| Name          | Value | Description                                                           |
| ------------- | ----- | --------------------------------------------------------------------- |
| `MATCHING_ID` | 0     | Removes only the entity on the same topic whose id matches the one provided. |
| `ALL`         | 1     | Removes every entity currently published on the same topic.                  |
