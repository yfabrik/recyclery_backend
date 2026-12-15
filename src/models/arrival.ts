import {
  DataTypes,
  Model,
  type BelongsToGetAssociationMixin,
  type BelongsToSetAssociationMixin,
  type CreationOptional,
  type ForeignKey,
  type InferAttributes,
  type InferCreationAttributes,
  type NonAttribute,
  type Sequelize,
} from "sequelize";
import type Category from "./category.ts";
import type CollectionPoint from "./collectionpoint.ts";
import type LabeledItem from "./labeleditem.ts";
import type { ModelStatics } from "./db-types.ts";
import type User from "./user.ts";
import {
  ARRIVAL_SOURCE_TYPES,
  ARRIVAL_STATUSES,
  type ArrivalSourceType,
  type ArrivalStatus,
} from "../constants/dbEnums.js";

export default class Arrival extends Model<
  InferAttributes<Arrival>,
  InferCreationAttributes<Arrival>
> {
  declare id: CreationOptional<number>;
  declare weight: number;
  declare arrival_date: Date;
  declare arrival_time: string | null;//TODO type regex ? type brand ?
  declare source_type: ArrivalSourceType;
  declare source_details: CreationOptional<string | null>;
  declare notes: CreationOptional<string | null>;
  declare status: CreationOptional<ArrivalStatus>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;

  declare processed_by: ForeignKey<User["id"]>;
  declare category_id: ForeignKey<Category["id"]>;
  declare subcategory_id: ForeignKey<Category["id"] | null>;
  declare collection_point_id: ForeignKey<CollectionPoint["id"] | null>;

  declare categorie?: NonAttribute<Category>;
  declare subcategorie?: NonAttribute<Category>;
  declare CollectionPoint?: NonAttribute<CollectionPoint>;
  declare User?: NonAttribute<User>;
  /** Set when the Arrival was labelled as a whole; it is labelled while any is left. */
  declare labeledItems?: NonAttribute<LabeledItem[]>;

  declare getCategorie: BelongsToGetAssociationMixin<Category>;
  declare setCategorie: BelongsToSetAssociationMixin<Category, Category["id"]>;
  declare getSubcategorie: BelongsToGetAssociationMixin<Category>;
  declare setSubcategorie: BelongsToSetAssociationMixin<
    Category,
    Category["id"]
  >;
  declare getCollectionPoint: BelongsToGetAssociationMixin<CollectionPoint>;
  declare setCollectionPoint: BelongsToSetAssociationMixin<
    CollectionPoint,
    CollectionPoint["id"]
  >;
  declare getUser: BelongsToGetAssociationMixin<User>;
  declare setUser: BelongsToSetAssociationMixin<User, User["id"]>;

  static associate(models: ModelStatics) {
    this.belongsTo(models.Category, {
      foreignKey:{ name:"category_id",allowNull: false},
      as: "categorie",
    });
    this.belongsTo(models.Category, {
      foreignKey: "subcategory_id",
      as: "subcategorie",
    });
    this.belongsTo(models.CollectionPoint, {
      foreignKey: "collection_point_id",
      onDelete: "RESTRICT",
      onUpdate: "CASCADE",
    });
    this.belongsTo(models.User, {
      foreignKey:{ name:"processed_by",allowNull: false},
      onDelete: "RESTRICT",
      onUpdate: "CASCADE",
    });
    this.hasMany(models.LabeledItem, {
      as: "labeledItems",
      foreignKey: { name: "arrival_id", allowNull: true },
      onDelete: "RESTRICT",
      onUpdate: "CASCADE",
    });
  }

  static initModel(sequelize: Sequelize) {
    return this.init(
      {
        id: {
          type: DataTypes.INTEGER.UNSIGNED,
          primaryKey: true,
          autoIncrement: true,
        },
        weight: { type: DataTypes.DECIMAL(10, 2), allowNull: false },
        arrival_date: {
          type: DataTypes.DATE,
          defaultValue: DataTypes.NOW,
          allowNull: false,
        },
        arrival_time: DataTypes.TIME,
        source_type: {
          type: DataTypes.ENUM(...ARRIVAL_SOURCE_TYPES),
          allowNull: false,
        },
        source_details: DataTypes.TEXT,
        notes: DataTypes.TEXT,
        status: {
          type: DataTypes.ENUM(...ARRIVAL_STATUSES),
          defaultValue: "received",
          allowNull: false,
        },
        createdAt: DataTypes.DATE,
        updatedAt: DataTypes.DATE,
      },
      {
        sequelize,
        modelName: "Arrival",
        indexes: [
          { fields: ["category_id"] },
          { fields: ["status"] },
          { fields: ["createdAt"] },
        ],
      },
    );
  }
}
